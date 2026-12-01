const { clampLimit } = require('../../shared/utils/clampLimit');
const Update = require('../../../models/Update');
const org = require('../../identity/queries/org');
const { hydrate } = require('../../identity/hydrate');

const POSTER = { type: 'user', fields: ['username', 'profilePicture', 'companyRole'] };
const MENTION = { type: 'user', fields: ['username', 'profilePicture'] };
const ROOMS = require('../../shared/utils/rooms');

function emit(io, companyId, event, payload) {
    if (!io) return;
    io.to(ROOMS.companyUpdates(companyId)).emit(event, payload);
}

async function postUpdate({ companyId, posterId, title, content, type, priority, visibility, targetDepartment, attachments, mentions, io }) {

    const ALLOWED_ROLES = ['manager', 'admin', 'owner'];
    const poster = await org.users.findOne({ _id: posterId, companyId });

    if (!poster) {
        const err = new Error('Poster not found in this company.');
        err.status = 403;
        throw err;
    }
    if (!ALLOWED_ROLES.includes(poster.companyRole)) {
        const err = new Error('Only managers, admins, and owners can post company updates.');
        err.status = 403;
        throw err;
    }

    const update = await Update.create({
        company: companyId,
        workspace: null,                         
        postedBy: posterId,
        title: title || null,
        message: content,
        type: type || 'general',
        priority: priority || 'normal',
        visibility: visibility || 'all',
        targetDepartment: targetDepartment || null,
        attachments: attachments || [],
        mentions: mentions || [],
    });

    const populated = await Update.findById(update._id).lean();
    await hydrate(populated, { postedBy: POSTER, mentions: MENTION });

    emit(io, companyId, 'company:update:created', populated);
    return populated;
}

async function getUpdates(companyId, { type, priority, search, limit = 50, page = 1 } = {}) {
    const filter = { company: companyId, isDeleted: false };

    if (type) filter.type = type;
    if (priority) filter.priority = priority;
    if (typeof search === 'string' && search.trim()) {
        // Literal text, never a pattern: a crafted regex could stall the database.
        const rx = require('../../shared/utils/escapeRegex').safeRegex(search.slice(0, 200));
        filter.$or = [{ message: rx }, { title: rx }];
    }

    const pageNo = Math.max(1, parseInt(page, 10) || 1);
    const skip = (pageNo - 1) * clampLimit(limit, { def: 50, max: 100 });

    const [updates, total] = await Promise.all([
        Update.find(filter)
            .sort({ isPinned: -1, createdAt: -1 })
            .skip(skip)
            .limit(clampLimit(limit, { def: 50, max: 100 }))
            .lean()
            .then((rows) => hydrate(rows, { postedBy: POSTER, mentions: MENTION })),
        Update.countDocuments(filter),
    ]);

    return { updates, total, page: pageNo, limit: clampLimit(limit, { def: 50, max: 100 }) };
}

async function deleteUpdate({ updateId, companyId, requesterId, requesterRole, io }) {
    const update = await Update.findOne({ _id: updateId, company: companyId, isDeleted: false });
    if (!update) {
        const err = new Error('Update not found.');
        err.status = 404;
        throw err;
    }

    const isPoster = update.postedBy.toString() === requesterId.toString();
    const isAdmin = ['admin', 'owner'].includes(requesterRole);

    if (!isPoster && !isAdmin) {
        const err = new Error('Only the original poster or an admin can delete this update.');
        err.status = 403;
        throw err;
    }

    update.isDeleted = true;
    await update.save();

    emit(io, companyId, 'company:update:deleted', { updateId });
    return { deleted: true, updateId };
}

async function addReaction({ updateId, companyId, userId, emoji, io }) {
    const update = await Update.findOne({ _id: updateId, company: companyId, isDeleted: false });
    if (!update) {
        const err = new Error('Update not found.');
        err.status = 404;
        throw err;
    }

    const existingIdx = update.reactions.findIndex(
        r => r.userId.toString() === userId.toString() && r.emoji === emoji
    );

    let action;
    if (existingIdx !== -1) {
        update.reactions.splice(existingIdx, 1);
        action = 'removed';
    } else {
        update.reactions.push({ emoji, userId });
        action = 'added';
    }

    await update.save();

    emit(io, companyId, 'company:update:reacted', {
        updateId, emoji, userId, action,
        reactions: update.reactions,
    });

    return { action, reactions: update.reactions };
}

async function markAsRead({ updateId, companyId, userId }) {
    await Update.findOneAndUpdate(
        { _id: updateId, company: companyId, isDeleted: false },
        { $addToSet: { readBy: userId } }
    );
    return { read: true };
}

module.exports = {
    postUpdate,
    getUpdates,
    deleteUpdate,
    addReaction,
    markAsRead,
};
