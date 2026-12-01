'use strict';
const { clampLimit } = require('../../shared/utils/clampLimit');
const logger = require('../../../utils/logger');
const { hydrate } = require('../../identity/hydrate');
const ACTOR = { type: 'user', fields: ['username', 'profilePicture', 'profile'] };

const mongoose = require('mongoose');
const ActivityEvent = require('../../models/ActivityEvent');
const { ACTIVITY_TYPES } = require('../../../../platform/sdk/events/activityEvents');

const VALID_TYPES = Object.values(ACTIVITY_TYPES);

exports.getFeed = async (req, res) => {
  try {
    const { workspaceId, limit = 20, before, type, actor } = req.query;

    if (!workspaceId) {
      return res.status(400).json({ message: 'workspaceId is required' });
    }

    const query = { workspaceId };

    
    if (before) {
      query.createdAt = { $lt: new Date(before) };
    }

    
    if (type) {
      if (!VALID_TYPES.includes(type)) {
        return res.status(400).json({
          message: `Invalid type. Must be one of: ${VALID_TYPES.join(', ')}`,
        });
      }
      query.type = type;
    }

    
    if (actor) {
      query.actor = actor;
    }

    const events = await ActivityEvent.find(query)
      .sort({ createdAt: -1 })
      .limit(clampLimit(limit, { def: 20, max: 50 }))
      .lean();
    await hydrate(events, { actor: ACTOR });

    return res.json({ events });
  } catch (err) {
    logger.error('[ActivityController] getFeed error:', err);
    return res.status(500).json({ message: 'Failed to fetch activity feed' });
  }
};

exports.getMyActivity = async (req, res) => {
  try {
    const { limit = 20, before } = req.query;
    const userId = req.user.sub;

    const query = { actor: userId };
    if (before) {
      query.createdAt = { $lt: new Date(before) };
    }

    const events = await ActivityEvent.find(query)
      .sort({ createdAt: -1 })
      .limit(clampLimit(limit, { def: 20, max: 50 }))
      .lean();
    await hydrate(events, { actor: ACTOR });

    return res.json({ events });
  } catch (err) {
    logger.error('[ActivityController] getMyActivity error:', err);
    return res.status(500).json({ message: 'Failed to fetch your activity' });
  }
};

exports.getStats = async (req, res) => {
  try {
    const { workspaceId } = req.query;

    if (!workspaceId) {
      return res.status(400).json({ message: 'workspaceId is required' });
    }

    const stats = await ActivityEvent.aggregate([
      { $match: { workspaceId: new mongoose.Types.ObjectId(workspaceId) } },
      { $group: { _id: '$type', count: { $sum: 1 } } },
      { $project: { _id: 0, type: '$_id', count: 1 } },
      { $sort: { count: -1 } },
    ]);

    return res.json({ stats });
  } catch (err) {
    logger.error('[ActivityController] getStats error:', err);
    return res.status(500).json({ message: 'Failed to fetch activity stats' });
  }
};
