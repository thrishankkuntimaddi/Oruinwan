'use strict';

/**
 * Sprints: list, create, edit and delete. Works on both task stores
 * (TASKS_STORE=pg -> PostgreSQL, otherwise MongoDB).
 *
 * Access: any active member of the workspace. Input is checked before it is saved
 * (name, dates in order, a known status, a bounded list of board columns), and each
 * sprint in the list carries its task counts so a client never has to load every task.
 */

const mongoose = require('mongoose');
const Sprint = require('../../../models/Sprint');
const identity = require('../../identity');
const { hydrateTaskUsers } = require('../tasks/tasks.hydrate');
const { tasksStore } = require('../tasks/tasks.store');
const { isValidId } = require('../../shared/utils/workspaceAccess');

// TASKS_STORE=pg keeps sprints in PostgreSQL (tasks/planning.repository.js).
const onPg = () => tasksStore() === 'pg';
const planning = () => require('../tasks/planning.repository');
const hydrateCreator = (docs) => hydrateTaskUsers(docs, ['createdBy']);

const STATUSES = ['planning', 'active', 'completed', 'cancelled'];
const NAME_MAX = 200;
const GOAL_MAX = 2000;
const MAX_COLUMNS = 20;
const COLUMN_NAME_MAX = 60;
const COLOR = /^#[0-9a-f]{3,8}$/i;

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });

/** Active member of the workspace (PostgreSQL identity store). */
async function _validateMember(userId, workspaceId) {
    const access = workspaceId ? await identity.workspaces.membership(workspaceId, userId) : null;
    if (!access || !access.member) throw fail(403, 'Access denied');
    return access.workspace;
}

function cleanDate(value, field) {
    const d = new Date(value);
    if (value === null || value === '' || value === undefined || Number.isNaN(d.getTime())) throw fail(400, `${field} must be a valid date`);
    return d;
}

function cleanColumns(cols) {
    if (!Array.isArray(cols) || cols.length === 0) throw fail(400, 'boardColumns must be a non-empty list');
    if (cols.length > MAX_COLUMNS) throw fail(400, `A sprint board has at most ${MAX_COLUMNS} columns`);
    return cols.map((c, i) => {
        const name = typeof c?.name === 'string' ? c.name.trim() : '';
        if (!name || name.length > COLUMN_NAME_MAX) throw fail(400, `Each column needs a name of 1-${COLUMN_NAME_MAX} characters`);
        const color = c.color === undefined ? '#6b7280' : c.color;
        if (typeof color !== 'string' || !COLOR.test(color)) throw fail(400, 'A column colour must be a hex colour like #3b82f6');
        const order = Number.isInteger(c.order) ? c.order : i;
        return { name, order, color };
    });
}

/** Validate and normalise a create/update body. Throws 400 on bad input. */
function cleanFields(data, { partial }) {
    const out = {};
    if (data.name !== undefined || !partial) {
        const name = typeof data.name === 'string' ? data.name.trim() : '';
        if (!name) throw fail(400, 'name must be a non-empty string');
        if (name.length > NAME_MAX) throw fail(400, `name is too long (${NAME_MAX} max)`);
        out.name = name;
    }
    if (data.goal !== undefined) {
        if (data.goal !== null && typeof data.goal !== 'string') throw fail(400, 'goal must be text');
        if ((data.goal || '').length > GOAL_MAX) throw fail(400, `goal is too long (${GOAL_MAX} max)`);
        out.goal = data.goal || '';
    }
    if (data.startDate !== undefined || !partial) out.startDate = cleanDate(data.startDate, 'startDate');
    if (data.endDate !== undefined || !partial) out.endDate = cleanDate(data.endDate, 'endDate');
    if (data.status !== undefined) {
        if (!STATUSES.includes(data.status)) throw fail(400, `status must be one of ${STATUSES.join(', ')}`);
        out.status = data.status;
    }
    if (data.boardColumns !== undefined) out.boardColumns = cleanColumns(data.boardColumns);
    return out;
}

function checkOrder(startDate, endDate) {
    if (startDate && endDate && new Date(startDate) > new Date(endDate)) throw fail(400, 'startDate must be before endDate');
}

/** { <sprintId>: { total, done } } for MongoDB, matching planning.sprintTaskCounts on PostgreSQL. */
async function mongoTaskCounts(ids) {
    if (!ids.length) return {};
    const Task = require('../../../models/Task');
    const rows = await Task.aggregate([
        { $match: { sprintId: { $in: ids.map((id) => new mongoose.Types.ObjectId(String(id))) }, deleted: { $ne: true } } },
        { $group: { _id: '$sprintId', total: { $sum: 1 }, done: { $sum: { $cond: [{ $eq: ['$status', 'done'] }, 1, 0] } } } },
    ]);
    const out = {};
    for (const r of rows) out[String(r._id)] = { total: r.total, done: r.done };
    return out;
}

async function getSprints(userId, workspaceId) {
    if (!workspaceId || typeof workspaceId !== 'string') throw fail(400, 'workspaceId required');
    await _validateMember(userId, workspaceId);
    if (onPg()) {
        const sprints = await planning().sprints.findMany({ workspace: workspaceId, deleted: false });
        const counts = await planning().sprintTaskCounts(sprints.map((x) => x._id));
        for (const x of sprints) x.taskCounts = counts[x._id] || { total: 0, done: 0 };
        await hydrateCreator(sprints);
        return { sprints };
    }
    const sprints = await Sprint.find({ workspace: workspaceId, deleted: false })
        .sort({ startDate: 1 })
        .lean();
    const counts = await mongoTaskCounts(sprints.map((x) => x._id));
    for (const x of sprints) x.taskCounts = counts[String(x._id)] || { total: 0, done: 0 };
    await hydrateCreator(sprints);
    return { sprints };
}

async function createSprint(userId, data = {}) {
    const { workspaceId } = data;
    if (!workspaceId || typeof workspaceId !== 'string') throw fail(400, 'workspaceId, name, startDate, endDate required');
    const fields = cleanFields(data, { partial: false });
    checkOrder(fields.startDate, fields.endDate);
    await _validateMember(userId, workspaceId);
    const user = await identity.users.findById(userId);
    const sprint = await (onPg() ? planning().sprints.insert.bind(planning().sprints) : Sprint.create.bind(Sprint))({
        workspace: workspaceId,
        company: user?.companyId || null,
        goal: '',
        status: 'planning',
        boardColumns: [
            { name: 'To Do',      order: 0, color: '#6b7280' },
            { name: 'In Progress', order: 1, color: '#3b82f6' },
            { name: 'Done',       order: 2, color: '#10b981' }
        ],
        ...fields,
        createdBy: userId
    });
    return { sprint };
}

async function loadSprint(userId, sprintId) {
    if (!onPg() && !isValidId(sprintId)) throw fail(404, 'Sprint not found');
    const sprint = onPg() ? await planning().sprints.findById(sprintId) : await Sprint.findById(sprintId);
    if (!sprint || sprint.deleted) throw fail(404, 'Sprint not found');
    await _validateMember(userId, sprint.workspace);
    return sprint;
}

async function updateSprint(userId, sprintId, data = {}) {
    const patch = cleanFields(data, { partial: true });
    const sprint = await loadSprint(userId, sprintId);
    checkOrder(patch.startDate || sprint.startDate, patch.endDate || sprint.endDate);
    if (onPg()) return { sprint: await planning().sprints.update(sprintId, patch) };
    Object.assign(sprint, patch);
    await sprint.save();
    return { sprint };
}

async function deleteSprint(userId, sprintId) {
    const sprint = await loadSprint(userId, sprintId);
    if (onPg()) {
        await planning().sprints.softDelete(sprintId);
        return { message: 'Sprint deleted' };
    }
    sprint.deleted = true;
    await sprint.save();
    return { message: 'Sprint deleted' };
}

module.exports = { getSprints, createSprint, updateSprint, deleteSprint, STATUSES };
