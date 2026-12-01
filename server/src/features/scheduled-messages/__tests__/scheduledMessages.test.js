'use strict';

const oid = (n) => n.toString(16).padStart(24, '0');
const ME = oid(1);
const WS = oid(50);
const CH = oid(10);

const store = new Map();
jest.mock('../../../../models/ScheduledMessage', () => ({
    countDocuments: jest.fn(async () => 0),
    create: jest.fn(async (doc) => ({ _id: '0000000000000000000000aa', ...doc, status: 'scheduled' })),
    find: jest.fn(),
    findOne: jest.fn(),
    findOneAndUpdate: jest.fn(),
    updateMany: jest.fn(async () => ({ modifiedCount: 0 })),
}));
jest.mock('../../channels/channel.model.js', () => ({ exists: jest.fn(async () => ({ _id: 'x' })) }));
jest.mock('../../../../models/DMSession', () => ({ exists: jest.fn(async () => null) }));
const mockSendChannel = jest.fn(async (req, res) => res.status(201).json({ message: { _id: '0000000000000000000000bb' } }));
jest.mock('../../../modules/messages/messages.controller', () => ({ sendChannelMessage: (...a) => mockSendChannel(...a), sendDirectMessage: jest.fn() }));

const ScheduledMessage = require('../../../../models/ScheduledMessage');
const Channel = require('../../channels/channel.model.js');
const service = require('../scheduledMessages.service');

const enc = { ciphertext: 'Y2lwaGVy', messageIv: 'aXY=', isEncrypted: true };
const inAnHour = () => new Date(Date.now() + 3600_000).toISOString();

beforeEach(() => {
    jest.clearAllMocks();
    store.clear();
});

test('schedules an encrypted message in a channel I am in, keeping only send fields', async () => {
    const s = await service.create(ME, { workspaceId: WS, kind: 'channel', conversationId: CH, sendAt: inAnHour(), body: { ...enc, channelId: 'other', senderId: 'evil' } });
    expect(s).toMatchObject({ kind: 'channel', conversationId: CH, status: 'scheduled' });
    const saved = ScheduledMessage.create.mock.calls[0][0];
    expect(saved.body).toEqual({ ...enc, type: 'message' });
});

test('refuses plain text, past times and conversations I am not in', async () => {
    await expect(service.create(ME, { workspaceId: WS, kind: 'channel', conversationId: CH, sendAt: inAnHour(), body: { text: 'hi' } })).rejects.toMatchObject({ statusCode: 400 });
    await expect(service.create(ME, { workspaceId: WS, kind: 'channel', conversationId: CH, sendAt: new Date().toISOString(), body: enc })).rejects.toMatchObject({ statusCode: 400 });
    Channel.exists.mockResolvedValueOnce(null);
    await expect(service.create(ME, { workspaceId: WS, kind: 'channel', conversationId: CH, sendAt: inAnHour(), body: enc })).rejects.toMatchObject({ statusCode: 404 });
});

test('the job sends due messages through the normal send path, as their author, once', async () => {
    const doc = { _id: oid(99), user: ME, workspace: WS, kind: 'channel', conversation: CH, body: { ...enc, type: 'message' }, status: 'scheduled', save: jest.fn() };
    ScheduledMessage.find.mockReturnValue({ sort: () => ({ limit: async () => [doc] }) });
    ScheduledMessage.findOneAndUpdate.mockResolvedValueOnce({ ...doc, status: 'sending', save: doc.save });
    const room = { emit: jest.fn() };
    room.to = jest.fn(() => room);
    const io = { to: jest.fn(() => room) };
    const n = await service.sendDue(io);
    expect(n).toBe(1);
    // The author's apps hear it was sent (web and phone rooms), so their lists update live.
    expect(io.to).toHaveBeenCalledWith(`user_${ME}`);
    expect(room.to).toHaveBeenCalledWith(`user:${ME}`);
    expect(room.emit).toHaveBeenCalledWith('scheduled-message:sent', expect.objectContaining({ id: String(oid(99)) }));
    const req = mockSendChannel.mock.calls[0][0];
    expect(req.user.sub).toBe(ME);
    expect(req.body).toMatchObject({ ...enc, channelId: CH, clientMessageId: `sched-${oid(99)}` });
    // Claimed atomically before sending, so a second instance can't send it again.
    expect(ScheduledMessage.findOneAndUpdate.mock.calls[0][0]).toMatchObject({ _id: oid(99), status: { $in: ['scheduled', 'failed'] } });
});

test('a send the server refuses is marked failed with the reason', async () => {
    mockSendChannel.mockImplementationOnce(async (req, res) => res.status(403).json({ message: 'Not a channel member' }));
    const saved = jest.fn();
    const claimed = { _id: oid(98), user: ME, workspace: WS, kind: 'channel', conversation: CH, body: enc, status: 'sending', save: saved };
    ScheduledMessage.find.mockReturnValue({ sort: () => ({ limit: async () => [claimed] }) });
    ScheduledMessage.findOneAndUpdate.mockResolvedValueOnce(claimed);
    const room = { emit: jest.fn() };
    room.to = () => room;
    await service.sendDue({ to: () => room });
    expect(room.emit).toHaveBeenCalledWith('scheduled-message:failed', expect.objectContaining({ error: 'Not a channel member' }));
    expect(claimed.status).toBe('failed');
    expect(claimed.error).toBe('Not a channel member');
});

test('keeps the key version it was encrypted with, and passes it to the send', async () => {
    await service.create(ME, { workspaceId: WS, kind: 'channel', conversationId: CH, sendAt: inAnHour(), body: { ...enc, keyVersion: 2 } });
    expect(ScheduledMessage.create.mock.calls[0][0].body).toEqual({ ...enc, keyVersion: 2, type: 'message' });
    const doc = { _id: oid(97), user: ME, workspace: WS, kind: 'channel', conversation: CH, body: { ...enc, keyVersion: 2, type: 'message' }, status: 'scheduled', save: jest.fn() };
    ScheduledMessage.find.mockReturnValue({ sort: () => ({ limit: async () => [doc] }) });
    ScheduledMessage.findOneAndUpdate.mockResolvedValueOnce({ ...doc, save: doc.save });
    const room = { emit: jest.fn() };
    room.to = () => room;
    await service.sendDue({ to: () => room });
    expect(mockSendChannel.mock.calls[0][0].body.keyVersion).toBe(2);
});

test('the conversation key changed since scheduling: failed, with a plain reason to schedule again', async () => {
    mockSendChannel.mockImplementationOnce(async (req, res) => res.status(409).json({ message: 'key changed', code: 'KEY_ROTATED', currentVersion: 3 }));
    const claimed = { _id: oid(96), user: ME, workspace: WS, kind: 'channel', conversation: CH, body: { ...enc, keyVersion: 2 }, status: 'sending', save: jest.fn() };
    ScheduledMessage.find.mockReturnValue({ sort: () => ({ limit: async () => [claimed] }) });
    ScheduledMessage.findOneAndUpdate.mockResolvedValueOnce(claimed);
    const room = { emit: jest.fn() };
    room.to = () => room;
    await service.sendDue({ to: () => room });
    expect(claimed.status).toBe('failed');
    expect(claimed.error).toMatch(/Schedule it again/);
});

describe('changing a message while the job sends it', () => {
    const waiting = (status) => ({ _id: oid(97), user: ME, status, save: jest.fn() });

    test('rescheduling or cancelling is one conditional write that leaves a message being sent alone', async () => {
        ScheduledMessage.findOne.mockResolvedValue(waiting('scheduled'));
        // The job claimed it between the read and the write: the write matches nothing.
        ScheduledMessage.findOneAndUpdate.mockReturnValueOnce({ lean: async () => null });
        await expect(service.reschedule(ME, oid(97), { sendAt: inAnHour() })).rejects.toMatchObject({ statusCode: 409 });
        expect(ScheduledMessage.findOneAndUpdate.mock.calls[0][0]).toMatchObject({ status: { $in: ['scheduled', 'failed'] } });

        ScheduledMessage.findOneAndUpdate.mockResolvedValueOnce(null);
        ScheduledMessage.findOne.mockResolvedValue(waiting('sending'));
        await expect(service.cancel(ME, oid(97))).rejects.toMatchObject({ statusCode: 409, message: 'It is being sent right now' });
    });

    test('a waiting message is rescheduled and cancelled normally', async () => {
        ScheduledMessage.findOne.mockResolvedValue(waiting('failed'));
        ScheduledMessage.findOneAndUpdate.mockReturnValueOnce({ lean: async () => ({ _id: oid(97), conversation: CH, status: 'scheduled', sendAt: new Date() }) });
        expect(await service.reschedule(ME, oid(97), { sendAt: inAnHour() })).toMatchObject({ status: 'scheduled' });
        ScheduledMessage.findOneAndUpdate.mockResolvedValueOnce({ _id: oid(97), status: 'cancelled' });
        expect(await service.cancel(ME, oid(97))).toEqual({ ok: true });
    });
});

describe('the job at scale', () => {
    const room = () => { const r = { emit: jest.fn() }; r.to = () => r; return r; };

    test('a send interrupted more than five minutes ago goes back to the queue', async () => {
        ScheduledMessage.find.mockReturnValue({ sort: () => ({ limit: async () => [] }) });
        const now = new Date('2026-12-01T09:00:00Z');
        await service.sendDue({ to: () => room() }, now);
        const [filter, update] = ScheduledMessage.updateMany.mock.calls[0];
        expect(filter).toEqual({ status: 'sending', updatedAt: { $lt: new Date('2026-12-01T08:55:00Z') } });
        expect(update).toEqual({ $set: { status: 'scheduled' } });
    });

    test('works through more than one batch, keeping each conversation in order', async () => {
        const CH2 = oid(11);
        const mk = (n, conversation) => ({ _id: oid(1000 + n), user: ME, workspace: WS, kind: 'channel', conversation, body: { ...enc, type: 'message' }, status: 'scheduled', save: jest.fn() });
        const first = Array.from({ length: 100 }, (_, i) => mk(i, i % 2 ? CH : CH2));
        const second = [mk(100, CH)];
        ScheduledMessage.find
            .mockReturnValueOnce({ sort: () => ({ limit: async () => first }) })
            .mockReturnValueOnce({ sort: () => ({ limit: async () => second }) });
        ScheduledMessage.findOneAndUpdate.mockImplementation(async (f) => ({ ...[...first, ...second].find((d) => d._id === f._id), status: 'sending', save: jest.fn() }));
        const sent = [];
        mockSendChannel.mockImplementation(async (req, res) => { sent.push(req.body.clientMessageId); return res.status(201).json({ message: { _id: oid(5000 + sent.length) } }); });

        expect(await service.sendDue({ to: () => room() })).toBe(101);
        const order = (conv) => sent.filter((id) => [...first, ...second].find((d) => `sched-${d._id}` === id).conversation === conv);
        const expected = (conv) => [...first, ...second].filter((d) => d.conversation === conv).map((d) => `sched-${d._id}`);
        expect(order(CH)).toEqual(expected(CH));
        expect(order(CH2)).toEqual(expected(CH2));
        ScheduledMessage.findOneAndUpdate.mockReset();
        mockSendChannel.mockImplementation(async (req, res) => res.status(201).json({ message: { _id: '0000000000000000000000bb' } }));
    });
});
