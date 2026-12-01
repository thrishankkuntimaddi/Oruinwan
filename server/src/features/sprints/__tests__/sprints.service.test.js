'use strict';

/**
 * Sprints: input is checked before it is saved, a bad id is a 404 (not a crash), only
 * workspace members reach a sprint, and the list carries task counts on MongoDB too.
 */

jest.mock('../../../../models/Sprint', () => require('../../roadmap/__tests__/fakeModel').makeFakeModel({ goal: '', status: 'planning', deleted: false }));
jest.mock('../../../../models/Task', () => ({ aggregate: jest.fn(async () => []) }));
jest.mock('../../tasks/tasks.hydrate', () => ({ hydrateTaskUsers: jest.fn(async (docs) => docs) }));

const mongoose = require('mongoose');
const identity = require('../../../identity');
const Sprint = require('../../../../models/Sprint');
const Task = require('../../../../models/Task');
const service = require('../sprints.service');

const oid = () => new mongoose.Types.ObjectId().toString();
const WS = oid();
const ALICE = oid();
const OUTSIDER = oid();

const valid = (over = {}) => ({ workspaceId: WS, name: 'Sprint 1', startDate: '2026-12-01', endDate: '2026-12-14', ...over });

beforeEach(() => {
    jest.restoreAllMocks();
    Sprint.reset();
    Task.aggregate.mockReset().mockResolvedValue([]);
    delete process.env.TASKS_STORE;
    jest.spyOn(identity.workspaces, 'membership').mockImplementation(async (ws, uid) => {
        const member = String(ws) === WS && String(uid) === ALICE ? { user: uid, role: 'member' } : null;
        return String(ws) === WS ? { workspace: { _id: WS }, member, role: member?.role || null, isAdmin: false } : null;
    });
    jest.spyOn(identity.users, 'findById').mockImplementation(async () => ({ companyId: null }));
});

describe('creating a sprint', () => {
    test.each([
        ['no name', { name: '  ' }],
        ['a name that is too long', { name: 'x'.repeat(201) }],
        ['a date that is not a date', { startDate: 'soon' }],
        ['an end before the start', { startDate: '2026-12-14', endDate: '2026-12-01' }],
        ['an unknown status', { status: 'done' }],
        ['too many board columns', { boardColumns: Array.from({ length: 21 }, (_, i) => ({ name: `c${i}` })) }],
        ['a column colour that is not a hex colour', { boardColumns: [{ name: 'To do', color: 'url(x)' }] }],
        ['a goal that is not text', { goal: { $gt: '' } }],
    ])('refuses %s', async (_label, over) => {
        await expect(service.createSprint(ALICE, valid(over))).rejects.toMatchObject({ statusCode: 400 });
        expect(Sprint._rows()).toHaveLength(0);
    });

    test('keeps a valid sprint, trimmed, with the default board', async () => {
        const { sprint } = await service.createSprint(ALICE, valid({ name: '  Sprint 1  ' }));
        expect(sprint).toMatchObject({ name: 'Sprint 1', status: 'planning', createdBy: ALICE });
        expect(sprint.boardColumns.map((c) => c.name)).toEqual(['To Do', 'In Progress', 'Done']);
    });

    test('someone outside the workspace cannot create one', async () => {
        await expect(service.createSprint(OUTSIDER, valid())).rejects.toMatchObject({ statusCode: 403 });
    });
});

describe('editing a sprint', () => {
    test('a bad id is a 404, and an edit keeps the dates in order against the saved ones', async () => {
        await expect(service.updateSprint(ALICE, 'not-an-id', { name: 'x' })).rejects.toMatchObject({ statusCode: 404 });
        const { sprint } = await service.createSprint(ALICE, valid());
        await expect(service.updateSprint(ALICE, String(sprint._id), { endDate: '2026-11-01' })).rejects.toMatchObject({ statusCode: 400 });
        const { sprint: done } = await service.updateSprint(ALICE, String(sprint._id), { status: 'active', name: 'Renamed' });
        expect(done).toMatchObject({ status: 'active', name: 'Renamed' });
    });

    test('an outsider can neither edit nor delete it', async () => {
        const { sprint } = await service.createSprint(ALICE, valid());
        await expect(service.updateSprint(OUTSIDER, String(sprint._id), { name: 'x' })).rejects.toMatchObject({ statusCode: 403 });
        await expect(service.deleteSprint(OUTSIDER, String(sprint._id))).rejects.toMatchObject({ statusCode: 403 });
        await service.deleteSprint(ALICE, String(sprint._id));
        await expect(service.deleteSprint(ALICE, String(sprint._id))).rejects.toMatchObject({ statusCode: 404 });
    });
});

describe('the sprint list', () => {
    test('carries each sprint\'s task counts, without loading the tasks', async () => {
        const { sprint: a } = await service.createSprint(ALICE, valid({ name: 'A' }));
        const { sprint: b } = await service.createSprint(ALICE, valid({ name: 'B' }));
        Task.aggregate.mockResolvedValue([{ _id: a._id, total: 7, done: 3 }]);
        const { sprints } = await service.getSprints(ALICE, WS);
        const byName = Object.fromEntries(sprints.map((x) => [x.name, x.taskCounts]));
        expect(byName).toEqual({ A: { total: 7, done: 3 }, B: { total: 0, done: 0 } });
        const match = Task.aggregate.mock.calls[0][0][0].$match;
        expect(match.sprintId.$in.map(String).sort()).toEqual([String(a._id), String(b._id)].sort());
        expect(match.deleted).toEqual({ $ne: true });
    });
});
