'use strict';

const aiCore        = require('../ai-core.service');
const { hydrate, userSelect } = require('../../../identity/hydrate');
const KnowledgePage = require('../../knowledge/KnowledgePage');
const ScheduledMeeting = require('../../../models/ScheduledMeeting');

// Workspace-wide answers only use meetings every member may see: never DM meetings, and not
// ad-hoc huddles of a channel (the caller may not be in it).
const WORKSPACE_VISIBLE = { $nor: [{ dmSessionId: { $ne: null } }, { kind: 'huddle', channelId: { $ne: null } }] };

/** A regex matching any of the first `max` words literally, or one that matches nothing. */
function literalWords(text, max) {
    const { escapeRegex } = require('../../../shared/utils/escapeRegex');
    const words = String(text || '').trim().split(/\s+/).filter(Boolean).slice(0, max).map((w) => escapeRegex(w.slice(0, 60)));
    return words.length ? new RegExp(words.join('|'), 'i') : /(?!)/;
}

async function search(query, workspaceId, context = {}) {
    if (!query || !workspaceId) return { results: [], cached: false };

    // Each word matched literally (a word like "(a+)+" must not become a pattern).
    const { escapeRegex } = require('../../../shared/utils/escapeRegex');
    const words = String(query).trim().split(/\s+/).filter(Boolean).slice(0, 12).map((w) => escapeRegex(w.slice(0, 60)));
    if (!words.length) return { results: [], cached: false };
    const regex = new RegExp(words.join('|'), 'i');

    
    const messages = [];
    const [pages] = await Promise.all([
        KnowledgePage.find({
            workspaceId,
            $or: [
                { title:   { $regex: regex } },
                { content: { $regex: regex } },
            ],
        })
            .limit(15)
            .select('title content updatedAt')
            .lean(),
    ]);

    
    const docs = [
        ...messages.map(m => ({
            id:      m._id.toString(),
            title:   `Message by ${m.sender?.username || 'User'}`,
            snippet: m.text.substring(0, 300),
            type:    'message',
            source:  m,
        })),
        ...pages.map(p => ({
            id:      p._id.toString(),
            title:   p.title || 'Knowledge Page',
            snippet: (p.content || '').replace(/#|\*|`|>/g, '').substring(0, 300),
            type:    'knowledge',
            source:  p,
        })),
    ];

    if (!docs.length) return { results: [], cached: false };

    // --- Second pass: semantic re-ranking ---
    const { results, cached } = await aiCore.semanticSearch(query, docs, { topK: 10, context });

    return {
        results: results.map(r => ({
            id:      r.id,
            title:   r.title,
            snippet: r.snippet,
            type:    r.type,
            score:   r.score,
        })),
        cached,
    };
}

// ─── AI Q&A ───────────────────────────────────────────────────────────────────

/**
 * Answer a workspace question using knowledge pages + recent meeting summaries as context.
 * @param {string} question
 * @param {string} workspaceId
 * @returns {Promise<{ answer: string, references: Array, fallback: boolean }>}
 */
async function askQuestion(question, workspaceId, context = {}) {
    if (!question) return { answer: 'Please provide a question.', references: [], fallback: true };

    // Fetch top 5 knowledge pages (relevance: regex match or most recent)
    const regex = literalWords(question, 5);
    const [pages, meetings] = await Promise.all([
        KnowledgePage.find({
            workspaceId,
            $or: [
                { title:   { $regex: regex } },
                { content: { $regex: regex } },
                { title: { $exists: true } }, // fallback: any page
            ],
        }).limit(5).select('title content updatedAt').lean(),

        ScheduledMeeting.find({
            workspaceId,
            status: 'completed',
            summary: { $exists: true, $ne: '' },
            ...WORKSPACE_VISIBLE,
        }).sort({ startTime: -1 }).limit(3).select('title summary startTime').lean(),
    ]);

    const contextDocs = [
        ...pages.map(p => ({
            title:   p.title || 'Knowledge Page',
            content: (p.content || '').substring(0, 2_000),
        })),
        ...meetings.map(m => ({
            title:   `Meeting: ${m.title}`,
            content: m.summary || '',
        })),
    ];

    const { answer, fallback } = await aiCore.answerQuestion(question, contextDocs, context);

    const references = [
        ...pages.slice(0, 3).map(p => ({ type: 'knowledge', title: p.title, id: p._id })),
        ...meetings.slice(0, 2).map(m => ({ type: 'meeting', title: m.title, id: m._id })),
    ];

    return { answer, references, fallback };
}

// ─── Meeting Query ────────────────────────────────────────────────────────────

/**
 * Query past meetings using natural language.
 * @param {string} question
 * @param {string} workspaceId
 * @returns {Promise<{ meetings: Array, answer: string, fallback: boolean }>}
 */
async function queryMeetings(question, workspaceId, context = {}) {
    const regex = literalWords(question, 5);

    const meetings = await ScheduledMeeting.find({
        workspaceId,
        ...WORKSPACE_VISIBLE,
        $or: [
            { title:    { $regex: regex } },
            { summary:  { $regex: regex } },
            { transcript: { $regex: regex } },
        ],
    })
        .sort({ startTime: -1 })
        .limit(10)
        .lean();

    const allMeetings = meetings.length
        ? meetings
        : await ScheduledMeeting.find({ workspaceId, status: 'completed', ...WORKSPACE_VISIBLE })
            .sort({ startTime: -1 })
            .limit(5)
            .lean();
    // Meeting creators live in PostgreSQL.
    await hydrate(allMeetings, { createdBy: userSelect('username profile') });

    const contextDocs = allMeetings.map(m => ({
        title:   m.title,
        content: [m.summary, m.transcript, m.sharedNotes].filter(Boolean).join('\n').substring(0, 2_000),
    }));

    const { answer, fallback } = await aiCore.answerQuestion(question, contextDocs, context);

    return {
        meetings: allMeetings.map(m => ({
            _id:       m._id,
            title:     m.title,
            startTime: m.startTime,
            status:    m.status,
            summary:   m.summary || null,
            createdBy: m.createdBy,
        })),
        answer,
        fallback,
    };
}

module.exports = { search, askQuestion, queryMeetings };
