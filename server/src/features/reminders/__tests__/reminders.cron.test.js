'use strict';

/**
 * Message reminders: each mockDue reminder is claimed once (two runs never both deliver it),
 * becomes a notification as well as a live event (so someone offline still gets it), and a
 * backlog is worked through in bounded batches.
 */

const WS = '64b000000000000000000001';
const CH = '64b0000000000000000000c1';
const ANA = '64b0000000000000000000a1';
const BEN = '64b0000000000000000000b1';

let mockDue;
let mockClaimed;
jest.mock('../../../modules/messages/messageReminder.model', () => ({
    find: jest.fn(() => {
        const batch = () => mockDue.filter((r) => !mockClaimed.has(r._id)).slice(0, 200);
        const c = { sort: () => c, limit: () => c, populate: () => c, lean: () => c, then: (ok, ko) => Promise.resolve(batch()).then(ok, ko) };
        return c;
    }),
    findOneAndUpdate: jest.fn(async (filter) => {
        if (mockClaimed.has(filter._id)) return null;
        mockClaimed.add(filter._id);
        return { _id: filter._id };
    }),
}));
jest.mock('../../../modules/messages/message.model', () => ({}));
jest.mock('../../../identity/hydrate', () => ({ hydrate: jest.fn(async (d) => d), USER_MIN: {} }));
jest.mock('../../../identity', () => ({ users: { findById: jest.fn(async () => ({ username: 'ben' })) } }));
jest.mock('../../../modules/conversations/conversationAccess', () => ({ checkMessageAccess: jest.fn(async () => ({ ok: true })) }));
jest.mock('../../../modules/notifications/notificationService', () => ({ messageReminder: jest.fn(async () => ({})) }));
jest.mock('../../../shared/jobs/scheduler', () => ({ scheduleJob: jest.fn() }));

const MessageReminder = require('../../../modules/messages/messageReminder.model');
const { checkMessageAccess } = require('../../../modules/conversations/conversationAccess');
const notifications = require('../../../modules/notifications/notificationService');
const { checkDueReminders } = require('../reminders.cron');

const reminder = (id, over = {}) => ({
    _id: id, userId: ANA, note: 'follow up', remindAt: new Date(0),
    messageId: { _id: `m-${id}`, workspace: WS, channel: CH, dm: null },
    ...over,
});
const io = () => {
    const sent = [];
    return { sent, to: (room) => ({ emit: (event, payload) => sent.push({ room, event, payload }) }) };
};

beforeEach(() => {
    jest.clearAllMocks();
    mockClaimed = new Set();
});

test('a due reminder is a live event and a notification that opens the conversation', async () => {
    mockDue = [reminder('r1')];
    const sock = io();
    expect(await checkDueReminders(sock)).toBe(1);
    expect(sock.sent).toEqual([expect.objectContaining({ room: `user_${ANA}`, event: 'reminder-fired' })]);
    expect(notifications.messageReminder).toHaveBeenCalledWith(sock, expect.objectContaining({
        recipientId: ANA, workspaceId: WS, channelId: CH, dmSessionId: null, messageId: 'm-r1', note: 'follow up', setByUsername: null,
    }));
});

test('a reminder someone set for you says who set it', async () => {
    mockDue = [reminder('r1', { setBy: BEN })];
    await checkDueReminders(io());
    expect(notifications.messageReminder.mock.calls[0][1].setByUsername).toBe('ben');
});

test('a reminder another run already claimed is not delivered twice', async () => {
    mockDue = [reminder('r1')];
    mockClaimed.add('r1');
    MessageReminder.find.mockImplementationOnce(() => {
        const c = { sort: () => c, limit: () => c, populate: () => c, lean: () => c, then: (ok) => Promise.resolve(mockDue).then(ok) };
        return c;
    });
    const sock = io();
    expect(await checkDueReminders(sock)).toBe(0);
    expect(sock.sent).toEqual([]);
    expect(notifications.messageReminder).not.toHaveBeenCalled();
});

test('a message they can no longer read is not delivered', async () => {
    mockDue = [reminder('r1')];
    checkMessageAccess.mockResolvedValueOnce({ ok: false });
    expect(await checkDueReminders(io())).toBe(0);
    expect(notifications.messageReminder).not.toHaveBeenCalled();
});

test('a backlog is worked through in batches of 200', async () => {
    mockDue = Array.from({ length: 450 }, (_, i) => reminder(`r${i}`));
    expect(await checkDueReminders(io())).toBe(450);
    expect(MessageReminder.find).toHaveBeenCalledTimes(3);
});
