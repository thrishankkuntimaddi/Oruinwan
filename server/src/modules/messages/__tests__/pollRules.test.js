'use strict';

/**
 * Message polls: a poll is checked before it is posted, stops taking votes at its end date,
 * and a vote is one atomic update (so simultaneous voters never overwrite each other).
 */

jest.mock('../message.model', () => ({ findById: jest.fn(), findOneAndUpdate: jest.fn() }));
jest.mock('../messageAccess', () => ({ canAccessMessage: jest.fn(async () => true), loadAccessibleMessage: jest.fn() }));
jest.mock('../../conversations/conversationRooms', () => ({ emitAboutMessage: jest.fn(async () => {}) }));
jest.mock('../../../identity', () => ({ users: { findManyByIds: jest.fn(async () => new Map()) } }));

const mongoose = require('mongoose');
const rules = require('../pollRules');
const Message = require('../message.model');
const { canAccessMessage } = require('../messageAccess');
const { emitAboutMessage } = require('../../conversations/conversationRooms');
const ctrl = require('../messages.controller');

const ME = new mongoose.Types.ObjectId().toString();
const MSG = new mongoose.Types.ObjectId().toString();

describe('cleanPoll', () => {
    const ok = { question: ' Lunch? ', options: ['Pizza', { text: ' Sushi ' }] };

    test('trims and keeps a valid poll; flags are strict booleans', () => {
        const p = rules.cleanPoll({ ...ok, allowMultiple: 'yes', anonymous: true }, ME);
        expect(p).toMatchObject({ question: 'Lunch?', allowMultiple: false, anonymous: true, isActive: true, totalVotes: 0, endDate: null });
        expect(p.options).toEqual([{ text: 'Pizza', votes: [] }, { text: 'Sushi', votes: [] }]);
    });

    test.each([
        ['a question that is not text', { ...ok, question: { $gt: '' } }],
        ['an over-long question', { ...ok, question: 'q'.repeat(301) }],
        ['one option', { ...ok, options: ['Only'] }],
        ['eleven options', { ...ok, options: Array.from({ length: 11 }, (_, i) => `o${i}`) }],
        ['an option that is not text', { ...ok, options: ['A', 42] }],
        ['an empty option', { ...ok, options: ['A', '  '] }],
        ['an over-long option', { ...ok, options: ['A', 'x'.repeat(101)] }],
        ['the same option twice', { ...ok, options: ['Pizza', 'pizza'] }],
        ['an end date in the past', { ...ok, endDate: '2000-01-01' }],
        ['an end date that is not a date', { ...ok, endDate: 'tomorrow' }],
    ])('refuses %s', (_label, poll) => {
        expect(() => rules.cleanPoll(poll, ME)).toThrow(expect.objectContaining({ status: 400 }));
    });
});

describe('cleanVote and isOpen', () => {
    const poll = { options: [{}, {}, {}], allowMultiple: false };
    test('picks must be whole, in-range indices; one pick unless the poll allows more', () => {
        expect(rules.cleanVote([1, 1], poll)).toEqual([1]);
        expect(rules.cleanVote([], poll)).toEqual([]);
        for (const bad of [['1'], [1.5], [-1], [3]]) expect(() => rules.cleanVote(bad, poll)).toThrow(expect.objectContaining({ status: 400 }));
        expect(() => rules.cleanVote([0, 2], poll)).toThrow(/only allows one/);
        expect(rules.cleanVote([0, 2], { ...poll, allowMultiple: true })).toEqual([0, 2]);
    });

    test('a poll past its end date is closed', () => {
        const now = new Date('2026-12-01T12:00:00Z');
        expect(rules.isOpen({ isActive: true, endDate: '2026-12-01T11:00:00Z' }, now)).toBe(false);
        expect(rules.isOpen({ isActive: true, endDate: '2026-12-02T00:00:00Z' }, now)).toBe(true);
        expect(rules.isOpen({ isActive: true, endDate: null }, now)).toBe(true);
        expect(rules.isOpen({ isActive: false }, now)).toBe(false);
    });
});

describe('voting', () => {
    function res() {
        const r = { statusCode: 200, body: null };
        r.status = (c) => { r.statusCode = c; return r; };
        r.json = (b) => { r.body = b; return r; };
        return r;
    }
    const vote = async (optionIndices, messageId = MSG) => {
        const r = res();
        await ctrl.voteOnPoll({ user: { sub: ME }, params: { messageId }, body: { optionIndices }, io: {} }, r);
        return r;
    };
    const pollMessage = (poll) => ({ _id: MSG, type: 'poll', poll: { options: [{ text: 'A', votes: [] }, { text: 'B', votes: [] }], isActive: true, ...poll } });

    beforeEach(() => jest.clearAllMocks());

    test('is a single atomic update that only matches an open poll, then is broadcast', async () => {
        Message.findById.mockResolvedValue(pollMessage());
        const after = { ...pollMessage({ totalVotes: 1 }), toObject() { return { _id: MSG }; } };
        after.poll.options[1].votes = [ME];
        Message.findOneAndUpdate.mockResolvedValue(after);
        const r = await vote([1]);
        expect(r.statusCode).toBe(200);
        const [filter, update] = Message.findOneAndUpdate.mock.calls[0];
        expect(filter).toMatchObject({ _id: MSG, 'poll.isActive': true });
        expect(Array.isArray(update)).toBe(true); // a pipeline: one write
        expect(emitAboutMessage).toHaveBeenCalledWith(expect.anything(), after, 'poll:vote_updated', expect.anything());
    });

    test('a poll that closed meanwhile, or past its end date, takes no vote', async () => {
        Message.findById.mockResolvedValue(pollMessage());
        Message.findOneAndUpdate.mockResolvedValue(null);
        expect((await vote([0])).statusCode).toBe(400);

        Message.findById.mockResolvedValue(pollMessage({ endDate: new Date(Date.now() - 1000) }));
        Message.findOneAndUpdate.mockClear();
        expect((await vote([0])).statusCode).toBe(400);
        expect(Message.findOneAndUpdate).not.toHaveBeenCalled();
    });

    test('a bad index is a 400 and a bad id a 404, never a server error', async () => {
        Message.findById.mockResolvedValue(pollMessage());
        expect((await vote(['0'])).statusCode).toBe(400);
        expect((await vote([0], 'nope')).statusCode).toBe(404);
        expect(Message.findOneAndUpdate).not.toHaveBeenCalled();
    });

    test('someone outside the conversation cannot vote', async () => {
        Message.findById.mockResolvedValue(pollMessage());
        canAccessMessage.mockResolvedValueOnce(false);
        expect((await vote([0])).statusCode).toBe(403);
    });
});
