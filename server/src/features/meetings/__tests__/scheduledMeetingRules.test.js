'use strict';

/**
 * Scheduled meetings:
 *  - a meeting in a channel or DM is announced only to that conversation's people, and the
 *    list leaves out meetings in conversations the caller is not in;
 *  - only the organiser (or a workspace admin) changes a meeting's status;
 *  - links are http(s) only, titles and durations are bounded.
 */

const http = require('http');
const express = require('express');

jest.mock('../../../shared/middleware/auth', () => (req, res, next) => {
    req.user = { sub: req.headers['x-user'] };
    next();
});
jest.mock('../../../identity/workspaces.repo', () => ({
    findById: jest.fn(), findManyByIds: jest.fn(async () => []), membership: jest.fn(), memberWorkspaceIds: jest.fn(async () => []),
}));
jest.mock('../../../identity/users.repo', () => ({ findManyByIds: jest.fn(async () => new Map()), findById: jest.fn(async () => null) }));
jest.mock('../../../models/ScheduledMeeting', () => ({
    findById: jest.fn(), find: jest.fn(), create: jest.fn(), deleteOne: jest.fn(), updateOne: jest.fn(), updateMany: jest.fn(),
}));
jest.mock('../../../modules/notifications/notificationService', () => ({ scheduleCreated: jest.fn(async () => []) }));
jest.mock('../../../modules/threads/threadAccess', () => ({ checkConversationAccess: jest.fn(async () => ({ ok: true })) }));
jest.mock('../conflicts', () => {
    const actual = jest.requireActual('../conflicts');
    return { ...actual, recordClashes: jest.fn(async () => []), clearClashes: jest.fn(async () => {}) };
});

const lean = (v) => ({ select: () => ({ lean: async () => v }), lean: async () => v });
jest.mock('../../channels/channel.model', () => ({ findById: jest.fn(), find: jest.fn() }));
jest.mock('../../../../models/DMSession', () => ({ findById: jest.fn(), find: jest.fn() }));

const workspacesRepo = require('../../../identity/workspaces.repo');
const ScheduledMeeting = require('../../../models/ScheduledMeeting');
const Channel = require('../../channels/channel.model');
const DMSession = require('../../../../models/DMSession');

const WS = '64b000000000000000000001';
const MEETING = '64b0000000000000000000e1';
const CHANNEL = '64b0000000000000000000f1';
const ORG = '64b0000000000000000000a1';
const MEMBER = '64b0000000000000000000b1';
const OTHER = '64b0000000000000000000b2';

const workspace = {
    _id: WS, company: null,
    members: [ORG, MEMBER, OTHER].map((user) => ({ user, role: 'member', status: 'active' })),
};

function chain(value) {
    const c = { select: () => c, sort: () => c, limit: () => c, lean: () => Promise.resolve(value), then: (ok, ko) => Promise.resolve(value).then(ok, ko) };
    return c;
}

let server, base, emitted;
beforeAll((done) => {
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
        req.io = { to: (rooms) => ({ emit: (event, payload) => emitted.push({ rooms: [].concat(rooms), event, payload }) }) };
        next();
    });
    app.use('/api/scheduled-meetings', require('../../../shared/middleware/auth'), require('../scheduled-meetings.routes'));
    server = http.createServer(app).listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; done(); });
});
afterAll((done) => { server.close(done); });

let meetingDoc;
beforeEach(() => {
    jest.clearAllMocks();
    emitted = [];
    workspacesRepo.findById.mockImplementation(async (id) => (String(id) === WS ? workspace : null));
    Channel.findById.mockReturnValue(lean({ _id: CHANNEL, workspace: WS, members: [{ user: ORG }, { user: MEMBER }] }));
    Channel.find.mockReturnValue(lean([]));
    DMSession.find.mockReturnValue(lean([]));
    meetingDoc = { _id: MEETING, workspaceId: WS, createdBy: ORG, status: 'scheduled', kind: 'scheduled', startTime: new Date(Date.now() + 3600e3), duration: 30 };
    ScheduledMeeting.findById.mockImplementation((id) => chain(id === MEETING ? meetingDoc : null));
    ScheduledMeeting.find.mockImplementation(() => chain([]));
    ScheduledMeeting.updateOne.mockResolvedValue({});
    ScheduledMeeting.updateMany.mockReturnValue(Promise.resolve({}));
    ScheduledMeeting.create.mockImplementation(async (doc) => ({ ...doc, _id: MEETING }));
});

async function call(method, path, user, body) {
    const res = await fetch(base + path, {
        method, headers: { 'content-type': 'application/json', 'x-user': user }, body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json() };
}

const create = (body, user = ORG) => call('POST', '/api/scheduled-meetings', user, {
    workspaceId: WS, title: 'Plan', startTime: new Date(Date.now() + 3600e3).toISOString(), ...body,
});

describe('input', () => {
    test('a javascript: link is refused; an https link is kept', async () => {
        let r = await create({ meetingLink: 'javascript:alert(1)' });
        expect(r.status).toBe(400);
        r = await create({ meetingLink: 'https://meet.example.com/abc' });
        expect(r.status).toBe(201);
        expect(ScheduledMeeting.create.mock.calls[0][0].meetingLink).toBe('https://meet.example.com/abc');
        r = await create({ meetingLink: 'meet.example.com/xyz' });
        expect(ScheduledMeeting.create.mock.calls[1][0].meetingLink).toBe('https://meet.example.com/xyz');
    });

    test('an absurd duration or an over-long title is refused', async () => {
        expect((await create({ duration: 100000 })).status).toBe(400);
        expect((await create({ title: 'x'.repeat(201) })).status).toBe(400);
        expect(ScheduledMeeting.create).not.toHaveBeenCalled();
    });
});

describe('status', () => {
    test('an attendee cannot mark the organiser\'s meeting done; the organiser can cancel it', async () => {
        let r = await call('PATCH', `/api/scheduled-meetings/${MEETING}`, MEMBER, { status: 'completed' });
        expect(r.status).toBe(403);
        expect(ScheduledMeeting.updateOne).not.toHaveBeenCalled();
        r = await call('PATCH', `/api/scheduled-meetings/${MEETING}`, ORG, { status: 'cancelled' });
        expect(r.status).toBe(200);
    });
});

describe('who hears about it', () => {
    test('a channel meeting goes to the channel\'s people, not the workspace', async () => {
        const r = await create({ channelId: CHANNEL });
        expect(r.status).toBe(201);
        const created = emitted.find((e) => e.event === 'schedule:created');
        expect(created.rooms).not.toContain(`workspace:${WS}`);
        expect(created.rooms.sort()).toEqual([`user:${MEMBER}`, `user:${ORG}`].sort());
    });

    test('a workspace meeting goes to the workspace', async () => {
        await create({});
        expect(emitted.find((e) => e.event === 'schedule:created').rooms).toEqual([`workspace:${WS}`]);
    });

    test('the list asks only for meetings the caller may see', async () => {
        Channel.find.mockReturnValue(lean([{ _id: CHANNEL }]));
        const r = await call('GET', `/api/scheduled-meetings?workspaceId=${WS}`, MEMBER);
        expect(r.status).toBe(200);
        const q = ScheduledMeeting.find.mock.calls[0][0];
        const visibility = q.$and[1].$or;
        expect(visibility).toEqual(expect.arrayContaining([
            { channelId: null, dmSessionId: null },
            { channelId: { $in: [CHANNEL] } },
            { createdBy: MEMBER },
        ]));
    });
});
