'use strict';

/**
 * Message polls: what a poll may contain, when it takes votes, and the vote itself.
 *
 * A vote is one atomic update (an aggregation-pipeline update): it removes the voter from
 * every option and adds them to the chosen ones in the same write, so two people voting at
 * the same moment never overwrite each other (a read-modify-save of the whole poll did).
 */

const mongoose = require('mongoose');

const QUESTION_MAX = 300;
const OPTION_MAX = 100;
const MIN_OPTIONS = 2;
const MAX_OPTIONS = 10;

const bad = (message) => Object.assign(new Error(message), { status: 400 });

/** The stored poll for a create request; throws { status: 400 } on bad input. */
function cleanPoll(poll, creatorId, now = new Date()) {
    if (!poll || typeof poll !== 'object') throw bad('poll.question and at least 2 options are required');
    const question = typeof poll.question === 'string' ? poll.question.trim() : '';
    if (!question) throw bad('poll.question and at least 2 options are required');
    if (question.length > QUESTION_MAX) throw bad(`The question is too long (${QUESTION_MAX} characters max)`);
    if (!Array.isArray(poll.options) || poll.options.length < MIN_OPTIONS) throw bad('poll.question and at least 2 options are required');
    if (poll.options.length > MAX_OPTIONS) throw bad(`Maximum ${MAX_OPTIONS} poll options allowed`);

    const texts = poll.options.map((opt) => {
        const raw = typeof opt === 'string' ? opt : opt && typeof opt.text === 'string' ? opt.text : null;
        const text = raw == null ? '' : raw.trim();
        if (!text) throw bad('Every option needs some text');
        if (text.length > OPTION_MAX) throw bad(`An option is too long (${OPTION_MAX} characters max)`);
        return text;
    });
    if (new Set(texts.map((t) => t.toLowerCase())).size !== texts.length) throw bad('Poll options must be different');

    let endDate = null;
    if (poll.endDate !== undefined && poll.endDate !== null && poll.endDate !== '') {
        endDate = new Date(poll.endDate);
        if (Number.isNaN(endDate.getTime())) throw bad('endDate must be a valid date');
        if (endDate <= now) throw bad('endDate must be in the future');
    }

    return {
        question,
        options: texts.map((text) => ({ text, votes: [] })),
        allowMultiple: poll.allowMultiple === true,
        anonymous: poll.anonymous === true,
        createdBy: creatorId,
        endDate,
        isActive: true,
        totalVotes: 0,
    };
}

/** True while the poll takes votes: not ended by hand and not past its end date. */
function isOpen(poll, now = new Date()) {
    if (!poll || !poll.isActive) return false;
    return !poll.endDate || new Date(poll.endDate) > now;
}

/** The chosen option indices, unique and in range; throws { status: 400 } otherwise. */
function cleanVote(optionIndices, poll) {
    if (!Array.isArray(optionIndices)) throw bad('optionIndices must be an array');
    const count = poll.options.length;
    const picks = [...new Set(optionIndices)];
    if (picks.some((i) => !Number.isInteger(i) || i < 0 || i >= count)) throw bad('Invalid option index');
    if (!poll.allowMultiple && picks.length > 1) throw bad('This poll only allows one selection');
    return picks;
}

/**
 * Pipeline update that sets one voter's choice (an empty list withdraws their vote) and
 * recounts the distinct voters, in a single write.
 */
function votePipeline(userId, picks) {
    const uid = new mongoose.Types.ObjectId(String(userId));
    return [
        {
            $set: {
                'poll.options': {
                    $map: {
                        input: { $range: [0, { $size: { $ifNull: ['$poll.options', []] } }] },
                        as: 'i',
                        in: {
                            $let: {
                                vars: { o: { $arrayElemAt: ['$poll.options', '$$i'] } },
                                in: {
                                    $mergeObjects: ['$$o', {
                                        votes: {
                                            $concatArrays: [
                                                { $filter: { input: { $ifNull: ['$$o.votes', []] }, as: 'v', cond: { $ne: ['$$v', uid] } } },
                                                { $cond: [{ $in: ['$$i', picks] }, [uid], []] },
                                            ],
                                        },
                                    }],
                                },
                            },
                        },
                    },
                },
            },
        },
        {
            $set: {
                'poll.totalVotes': {
                    $size: {
                        $reduce: {
                            input: '$poll.options',
                            initialValue: [],
                            in: { $setUnion: ['$$value', { $ifNull: ['$$this.votes', []] }] },
                        },
                    },
                },
            },
        },
    ];
}

/** Filter that only matches a poll still taking votes (so a vote never lands on a closed one). */
function openPollFilter(messageId, now = new Date()) {
    return {
        _id: messageId,
        type: 'poll',
        'poll.isActive': true,
        $or: [{ 'poll.endDate': null }, { 'poll.endDate': { $gt: now } }],
    };
}

module.exports = { cleanPoll, cleanVote, isOpen, votePipeline, openPollFilter, QUESTION_MAX, OPTION_MAX, MAX_OPTIONS };
