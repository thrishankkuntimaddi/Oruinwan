'use strict';

const mongoose = require('mongoose');
const Channel = require('./channel.model.js');
const { recordAdminAction } = require("../../shared/adminAudit");
const identity = require('../../identity');
const { hydrate } = require('../../identity/hydrate');
const Message = require('../../modules/messages/message.model.js');
const { saveWithRetry } = require('../../../utils/mongooseRetry');
const { handleError, badRequest, forbidden } = require('../../../utils/responseHelpers');
const { isMember, normalizeMemberFormat } = require('../../../utils/memberHelpers');
const {} = require('../../../utils/socketHelpers');
const conversationKeysService = require('../../modules/conversations/conversationKeys.service');
const logger = require('../../shared/utils/logger');
const notificationService = require('../../modules/notifications/notificationService');

/** The person's role in the workspace, or null unless they are an active member of it. */
async function activeRole(workspaceId, userId) {
  if (!workspaceId || !userId) return null;
  const ws = await identity.workspaces.findById(workspaceId);
  const m = (ws?.members || []).find(
    (x) => String(x.user?._id || x.user) === String(userId) && (x.status || 'active') === 'active'
  );
  return m ? (m.role || 'member') : null;
}

async function isWorkspaceOwner(userId, workspaceId) {
  const role = await activeRole(workspaceId, userId);
  return role === 'owner' || role === 'admin';
}

/**
 * Channel admins and workspace owners/admins manage a channel, but only while they are
 * still active in its workspace: a suspended or removed member keeps no admin rights.
 */
async function canManage(channel, userId) {
  const role = await activeRole(channel.workspace, userId);
  if (!role) return false;
  return role === 'owner' || role === 'admin' || channel.isAdmin(userId);
}

const NAME_MAX = 80;
const DESCRIPTION_MAX = 1000;
const TAB_NAME_MAX = 100;
const TAB_CONTENT_MAX = 500000;
const TAB_TYPES = ['canvas', 'tasks'];

/** A trimmed channel name, or an error message. */
function checkName(name) {
  if (typeof name !== 'string' || !name.trim()) return { error: 'Channel name required' };
  if (name.trim().length > NAME_MAX) return { error: `Channel name must be at most ${NAME_MAX} characters` };
  return { value: name.trim() };
}

function checkDescription(description) {
  if (description === undefined) return { value: undefined };
  if (description === null) return { value: '' };
  if (typeof description !== 'string') return { error: 'Description must be text' };
  if (description.length > DESCRIPTION_MAX) return { error: `Description must be at most ${DESCRIPTION_MAX} characters` };
  return { value: description };
}

/** Active workspace members see public channels; private ones only their own members. */
async function canSeeChannel(channel, userId) {
  if (!(await activeRole(channel.workspace, userId))) return false;
  if (!channel.isPrivate || channel.isDefault) return true;
  return isMember(channel.members, userId);
}

/** Private channels are never discoverable nor shared publicly; public ones are both findable and joinable. */
function setPrivacy(channel, isPrivate) {
  channel.isPrivate = isPrivate;
  channel.isDiscoverable = !isPrivate;
  if (isPrivate) channel.isPublic = false;
}

const isText = (v) => typeof v === 'string';

/** Why a tab's fields are refused, or null when they are fine. Only the fields given are checked. */
function checkTabFields({ name, type, content, drawingData, emoji, coverColor, wordCount }, { requireName = false } = {}) {
  if (requireName || name !== undefined) {
    if (!isText(name) || !name.trim()) return "Tab name is required";
    if (name.trim().length > TAB_NAME_MAX) return `Tab name must be at most ${TAB_NAME_MAX} characters`;
  }
  if (type !== undefined && !TAB_TYPES.includes(type)) return `Tab type must be one of: ${TAB_TYPES.join(', ')}`;
  if (content !== undefined && (!isText(content) || content.length > TAB_CONTENT_MAX)) return "Canvas content is too large";
  if (drawingData !== undefined && (!Array.isArray(drawingData) || JSON.stringify(drawingData).length > TAB_CONTENT_MAX * 4)) {
    return "Drawing is too large";
  }
  if (emoji !== undefined && (!isText(emoji) || emoji.length > 32)) return "Invalid emoji";
  if (coverColor !== undefined && (!isText(coverColor) || !/^(#[0-9a-f]{3,8}|var\(--[a-z0-9-]{1,40}\)|[a-z]{3,20})$/i.test(coverColor))) return "Invalid cover color";
  if (wordCount !== undefined && !(Number.isInteger(wordCount) && wordCount >= 0)) return "Invalid word count";
  return null;
}

const isDuplicateName = (err) => err?.code === 11000;
const DUPLICATE_NAME = 'A channel with this name already exists in this workspace';

exports.createChannel = async (req, res) => {
  logger.debug('createChannel invoked');
  try {
    const userId = req.user.sub;
    const { name, description = "", isPrivate = false, memberIds = [], workspaceId } = req.body;

    if (!workspaceId) {
      return res.status(400).json({ message: "Workspace ID is required" });
    }

    const checkedName = checkName(name);
    if (checkedName.error) return res.status(400).json({ message: checkedName.error });
    const checkedDescription = checkDescription(description);
    if (checkedDescription.error) return res.status(400).json({ message: checkedDescription.error });
    if (!Array.isArray(memberIds) || memberIds.some((id) => !mongoose.Types.ObjectId.isValid(String(id)))) {
      return res.status(400).json({ message: "memberIds must be a list of user ids" });
    }
    if (memberIds.length > 500) {
      return res.status(400).json({ message: "Add at most 500 people when creating a channel; add more afterwards" });
    }
    if (!mongoose.Types.ObjectId.isValid(String(workspaceId))) {
      return res.status(400).json({ message: "Invalid workspace ID" });
    }

    const workspace = await identity.workspaces.findById(workspaceId);
    if (!workspace) {
      return res.status(404).json({ message: "Workspace not found" });
    }
    const activeMembers = (workspace.members || []).filter(m => (m.status || 'active') === 'active');
    const membership = activeMembers.find(m => String(m.user) === String(userId));
    if (!membership) {
      return res.status(403).json({ message: "You are not a member of this workspace" });
    }
    const isWorkspaceAdmin = membership.role === 'admin' || membership.role === 'owner';
    if (!isWorkspaceAdmin && workspace.settings?.allowMemberChannelCreation === false) {
      return res.status(403).json({ message: "Channel creation is disabled for members in this workspace" });
    }

    const distinctMemberIds = Array.from(new Set([userId, ...(memberIds || [])].map(String)));

    const workspaceMemberIds = new Set(activeMembers.map(m => String(m.user)));
    const outsiders = distinctMemberIds.filter(id => !workspaceMemberIds.has(id));
    if (outsiders.length > 0) {
      return res.status(403).json({ message: "Cannot add users who are not workspace members to this channel", invalidMembers: outsiders });
    }

    
    const members = distinctMemberIds.map(id => ({
      user: id,
      joinedAt: new Date()
    }));

    let channel;
    try {
      channel = await Channel.create({
        workspace: workspaceId,
        company: workspace.company || null,
        name: checkedName.value,
        description: checkedDescription.value || "",
        members,
        // The creator runs the channel: without this nobody (but workspace admins) could manage it.
        admins: [userId],
        createdBy: userId,
        isPrivate: !!isPrivate,
        // Public or private, nothing in between: every public channel can be found and joined.
        isDiscoverable: !isPrivate,
      });
    } catch (createErr) {
      if (isDuplicateName(createErr)) return res.status(409).json({ message: DUPLICATE_NAME });
      throw createErr;
    }

    try {
      logger.debug({ channelId: channel._id, channelName: channel.name }, '[PHASE 5] Generating conversation key');
      await conversationKeysService.generateConversationKeyServerSide(
        channel._id.toString(),
        'channel',
        workspaceId,
        distinctMemberIds,
        userId
      );
      logger.info({ channelId: channel._id, channelName: channel.name }, '[PHASE 5] Conversation key created');
    } catch (keyError) {
      logger.error({ err: keyError, channelId: channel._id }, '[PHASE 5] Failed to generate conversation key');

      
      await Channel.findByIdAndDelete(channel._id);

      
      if (keyError.message && keyError.message.includes('IDENTITY_KEY_REQUIRED')) {
        return res.status(400).json({
          message: 'Cannot create encrypted channel: Identity key not found. Please ensure E2EE is initialized.',
          error: 'IDENTITY_KEY_REQUIRED'
        });
      }

      return res.status(500).json({
        message: 'Failed to initialize channel encryption',
        error: 'KEY_GENERATION_FAILED'
      });
    }

    const payload = {
      _id: channel._id,
      name: channel.name,
      description: channel.description,
      members: channel.members,
      isPrivate: channel.isPrivate,
      createdBy: channel.createdBy,
      createdAt: channel.createdAt,
      workspace: channel.workspace,
    };

    const io = req.app?.get("io");
    if (io) {
      
      if (isPrivate) {
        distinctMemberIds.forEach(mId => {
          io.to(`user_${mId}`).emit("channel-created", payload);
        });
      } else {
        io.to(`workspace_${workspaceId}`).emit("channel-created", payload);
      }
    }

    
    try {
      const creator = await identity.users.findById(userId);
      const systemMsg = await Message.create({
        type: 'system',
        systemEvent: 'channel_created',
        sender: userId,
        channel: channel._id,
        workspace: workspaceId,
        systemData: {
          userId,
          userName: creator?.username || 'Someone',
          channelId: channel._id,
          channelName: channel.name,
        },
      });

      if (io) {
        io.to(`channel:${channel._id}`).emit('new-message', systemMsg);
      }
      logger.debug({ channelName: channel.name }, '[SYSTEM] channel_created event emitted');
      // Everyone the creator put in the channel hears about it (bell + phone push), even offline.
      for (const mId of distinctMemberIds) {
        if (mId === String(userId)) continue;
        notificationService.channelAdded(io, {
          recipientId: mId, workspaceId, channelId: channel._id, channelName: channel.name,
          addedBy: creator?.username, isPrivate: !!channel.isPrivate,
        }).catch(() => {});
      }
    } catch (sysErr) {
      logger.error({ err: sysErr }, '[SYSTEM MSG] Failed to create channel_created system message');
    }
    

    return res.status(201).json({ channel: payload });
  } catch (err) {
    return handleError(res, err, "CREATE CHANNEL ERROR");
  }
};

exports.getMyChannels = async (req, res) => {
  try {
    const userId = req.user.sub;
    const { workspaceId } = req.query;

    if (!workspaceId || !mongoose.Types.ObjectId.isValid(String(workspaceId))) {
      return res.status(400).json({ message: "Workspace ID is required" });
    }
    // Public channels are public to the workspace, not to every signed-in account.
    if (!(await activeRole(workspaceId, userId))) {
      return res.status(403).json({ message: "You are not a member of this workspace" });
    }

    const channels = await Channel.find({
      workspace: workspaceId,
      $or: [
        { isDefault: true },                                    
        { isPrivate: false },            
        { 'members.user': userId }                              
      ]
    })
      .select("-__v")
      .lean();

    const messagesService = require('../../modules/messages/messages.service');
    const unreadCounts = await messagesService.getChannelUnreadCounts(userId, channels);
    for (const ch of channels) ch.unreadCount = unreadCounts.get(String(ch._id)) || 0;

    return res.json({ channels });
  } catch (err) {
    return handleError(res, err, "GET MY CHANNELS ERROR");
  }
};

exports.getPublicChannelList = async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(parseInt(req.query.limit) || 20, 100);
    const skip = (page - 1) * limit;

    const [channels, total] = await Promise.all([
      Channel.find({ isPublic: true, isArchived: false })
        .select("_id name description topic workspace createdBy createdAt memberCount")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Channel.countDocuments({ isPublic: true, isArchived: false })
    ]);

    
    const enriched = channels.map(ch => ({
      ...ch,
      memberCount: ch.memberCount || 0
    }));

    return res.json({ channels: enriched, total, page, totalPages: Math.ceil(total / limit) });
  } catch (err) {
    return handleError(res, err, "GET PUBLIC CHANNEL LIST ERROR");
  }
};

exports.getPublicChannelById = async (req, res) => {
  try {
    // Not public (or no such channel) look the same: the page doesn't confirm a private one exists.
    if (!mongoose.Types.ObjectId.isValid(String(req.params.id))) return res.status(404).json({ message: "Channel not found" });
    const channel = await Channel.findById(req.params.id)
      .select("_id name description topic workspace createdBy createdAt isPublic isArchived")
      .lean();
    if (channel) await hydrate(channel, { createdBy: { type: 'user', fields: ['username'] } });

    if (!channel) return res.status(404).json({ message: "Channel not found" });
    if (!channel.isPublic || channel.isArchived) return res.status(404).json({ message: "Channel not found" });

    return res.json({ channel });
  } catch (err) {
    return handleError(res, err, "GET PUBLIC CHANNEL ERROR");
  }
};

exports.togglePublicChannel = async (req, res) => {
  try {
    const userId = req.user.sub;
    const channelId = req.params.id;
    const { isPublic } = req.body;

    if (typeof isPublic !== "boolean") {
      return res.status(400).json({ message: "isPublic (boolean) is required" });
    }

    const channel = await Channel.findById(channelId);
    if (!channel) return res.status(404).json({ message: "Channel not found" });

    
    if (!await canManage(channel, userId)) {
      return res.status(403).json({ message: "Only channel admins or workspace owners can change public status" });
    }

    
    if (isPublic && channel.isPrivate) {
      return res.status(400).json({ message: "Make the channel non-private before sharing publicly" });
    }

    channel.isPublic = isPublic;
    await channel.save();

    const io = req.app?.get("io");
    if (io) {
      io.to(`channel:${channelId}`).emit("channel-updated", {
        channelId,
        isPublic: channel.isPublic
      });
    }

    return res.json({ message: `Channel is now ${isPublic ? "public" : "private"}`, isPublic: channel.isPublic });
  } catch (err) {
    return handleError(res, err, "TOGGLE PUBLIC CHANNEL ERROR");
  }
};

exports.inviteToChannel = async (req, res) => {
  logger.debug('inviteToChannel invoked');
  try {
    const userId = req.user.sub;
    const channelId = req.params.id;
    const { userId: inviteeId } = req.body;
    if (!inviteeId || !mongoose.Types.ObjectId.isValid(String(inviteeId))) {
      return res.status(400).json({ message: "userId of the member to invite is required" });
    }

    const channel = await Channel.findById(channelId);
    if (!channel) return res.status(404).json({ message: "Channel not found" });

    // Adding puts the person straight into the channel (no invitation to accept).
    // Workspace owners and admins may add to any channel; channel admins to theirs;
    // members of a public channel to that channel.
    const workspace = await identity.workspaces.findById(channel.workspace);
    const activeIn = (uid) => (workspace?.members || []).find(
      (m) => String(m.user) === String(uid) && (m.status || 'active') === 'active'
    );
    if (!activeIn(userId)) return forbidden(res, "You are not a member of this workspace");
    const myRole = activeIn(userId)?.role;
    const workspaceAdmin = myRole === 'owner' || myRole === 'admin';
    if (channel.isPrivate) {
      if (!workspaceAdmin && !channel.isAdmin(userId)) {
        return res.status(403).json({
          message: "Only channel admins can add people to private channels"
        });
      }
    } else if (!workspaceAdmin && !isMember(channel.members, userId)) {
      return forbidden(res, "Not a channel member");
    }
    if (!activeIn(inviteeId)) {
      return res.status(400).json({ message: "Add them to the workspace first" });
    }

    
    const isAlreadyMember = isMember(channel.members, inviteeId);

    if (isAlreadyMember) {
      return res.status(400).json({ message: "User already a member" });
    }

    
    channel.members = normalizeMemberFormat(channel.members, channel.createdAt);

    channel.members.push({
      user: inviteeId,
      joinedAt: new Date()
    });

    
    const isChannelCreator = String(channel.createdBy) === String(inviteeId);
    if (isChannelCreator && !channel.admins.some(adminId => String(adminId) === String(inviteeId))) {
      channel.admins.push(inviteeId);

    }

    await saveWithRetry(channel);

    
    try {
      const hasKeys = await conversationKeysService.hasConversationKeys(channelId, 'channel');

      if (hasKeys) {
        const distributed = await conversationKeysService.distributeKeyToNewMember(
          channelId,
          'channel',
          inviteeId
        );

        if (distributed) {
          logger.info({ channelName: channel.name, userId: inviteeId }, '[PHASE 4] Conversation key distributed');
        } else {
          logger.warn({ channelName: channel.name, userId: inviteeId }, '[PHASE 4] Could not distribute key — client-side handling required');
        }
      }
    } catch (keyError) {
      logger.error({ err: keyError.message, channelName: channel.name }, '[PHASE 4] Key distribution failed (non-blocking)');
    }

    
    const io = req.app?.get("io");
    if (io) {
      io.to(`channel:${channelId}`).emit("channel-member-added", {
        channelId,
        userId: inviteeId,
      });
      // The person added isn't in the channel's room yet: tell them directly (web and phone).
      io.to(`user_${inviteeId}`).to(`user:${inviteeId}`).emit("invited-to-channel", { channelId, channelName: channel.name });
    }

    
    try {
      const [inviter, invitee] = await Promise.all([
        identity.users.findById(userId),
        identity.users.findById(inviteeId),
      ]);

      const systemMsg = await Message.create({
        type: 'system',
        systemEvent: 'member_invited',
        sender: userId,
        channel: channelId,
        workspace: channel.workspace,
        systemData: {
          inviterId: userId,
          inviterName: inviter?.username || 'Someone',
          invitedUserId: inviteeId,
          invitedUserName: invitee?.username || 'Someone',
          channelId,
          channelName: channel.name,
        },
      });

      if (io) io.to(`channel:${channelId}`).emit('new-message', systemMsg);
      // The live event above only reaches open apps: also a stored notification and a phone push.
      if (String(inviteeId) !== String(userId)) {
        notificationService.channelAdded(io, {
          recipientId: inviteeId, workspaceId: channel.workspace, channelId, channelName: channel.name,
          addedBy: inviter?.username, isPrivate: !!channel.isPrivate,
        }).catch(() => {});
      }
    } catch (sysErr) {
      logger.error({ err: sysErr }, '[SYSTEM MSG] member_invited failed');
    }
    

    return res.json({ channelId, userId: inviteeId });
  } catch (err) {
    return handleError(res, err, "INVITE ERROR");
  }
};

exports.removeChannelMember = async (req, res) => {
  try {
    const userId = req.user.sub;
    const channelId = req.params.id;
    const { userId: victimId } = req.body || {};
    if (!victimId || !mongoose.Types.ObjectId.isValid(String(victimId))) {
      return res.status(400).json({ message: "userId of the member to remove is required" });
    }

    const channel = await Channel.findById(channelId);
    if (!channel) return res.status(404).json({ message: "Channel not found" });

    
    if (!await canManage(channel, userId)) {
      return res.status(403).json({ message: "Only channel admins or workspace owners can remove members" });
    }
    // Default channels hold the whole workspace (new members are added, nobody leaves).
    if (channel.isDefault) return res.status(400).json({ message: "Everyone in the workspace is in default channels. Turn off 'Default channel' for this channel first." });

    
    if (await isWorkspaceOwner(victimId, channel.workspace) && !await isWorkspaceOwner(userId, channel.workspace)) {
      return res.status(403).json({ message: "Workspace owners cannot be removed from channels" });
    }

    
    if (channel.isAdmin(victimId) && String(channel.createdBy) !== String(userId)
      && !await isWorkspaceOwner(userId, channel.workspace)) {
      return res.status(403).json({ message: "Cannot remove an admin. Demote them first." });
    }

    if (!isMember(channel.members, victimId)) {
      return res.status(400).json({ message: "User is not a member of this channel" });
    }
    channel.members = channel.members.filter(
      (m) => String(m.user?._id || m.user) !== String(victimId)
    );
    // A removed member keeps no admin rights over the channel.
    channel.admins = (channel.admins || []).filter((a) => String(a) !== String(victimId));
    await saveWithRetry(channel);
    // Gone from the channel: no live messages, no key copy.
    await require('../../modules/conversations/conversationRooms').evictFromChannel(req.app?.get("io"), channelId, victimId);

    const io = req.app?.get("io");
    if (io) {
      io.to(`channel:${channelId}`).emit("channel-member-removed", { channelId, userId: victimId });
      io.to(`user_${victimId}`).emit("removed-from-channel", { channelId });
    }

    return res.json({ channelId, userId: victimId });
  } catch (err) {
    logger.error({ err }, 'REMOVE MEMBER ERROR');
    return res.status(500).json({ message: 'Server error' });
  }
};

exports.joinChannel = async (req, res) => {
  logger.debug('joinChannel invoked');
  try {
    const userId = req.user.sub;
    const channelId = req.params.id;

    const channel = await Channel.findById(channelId);
    if (!channel) return res.status(404).json({ message: "Channel not found" });

    if (channel.isPrivate) return res.status(403).json({ message: "Cannot join private channel without an invitation" });
    // Only the channel's own workspace members can join it (same rule as join-via-link).
    const { isActiveWorkspaceMember } = require('../../modules/conversations/conversationAccess');
    if (!(await isActiveWorkspaceMember(channel.workspace, userId))) {
      return res.status(404).json({ message: "Channel not found" });
    }


    
    const isAlreadyMember = isMember(channel.members, userId);

    if (!isAlreadyMember) {
      
      channel.members = normalizeMemberFormat(channel.members, channel.createdAt);

      channel.members.push({
        user: userId,
        joinedAt: new Date()
      });
      await saveWithRetry(channel);
    }

    
    try {
      const hasKeys = await conversationKeysService.hasConversationKeys(channelId, 'channel');

      if (hasKeys) {
        const distributed = await conversationKeysService.distributeKeyToNewMember(
          channelId,
          'channel',
          userId,
          channel.workspace.toString()
        );

        if (distributed) {
          logger.info({ userId }, '[E2EE] Conversation key distributed to joining member');
        } else {
          logger.warn({ userId }, '[E2EE] Could not auto-distribute key — client-side handling required');
        }
      }
    } catch (keyError) {
      logger.error({ err: keyError.message }, '[E2EE] Key distribution failed (non-blocking)');
    }

    
    const io = req.app?.get("io");
    if (io) {
      io.to(`channel:${channelId}`).emit("channel-member-joined", { channelId, userId });
    }

    
    try {
      const joiner = await identity.users.findById(userId);
      const systemMsg = await Message.create({
        type: 'system',
        systemEvent: 'member_joined',
        sender: userId,
        channel: channelId,
        workspace: channel.workspace,
        systemData: {
          userId,
          userName: joiner?.username || 'Someone',
          channelId,
          channelName: channel.name,
        },
      });
      const ioInst = req.app?.get('io');
      if (ioInst) ioInst.to(`channel:${channelId}`).emit('new-message', systemMsg);
    } catch (sysErr) {
      logger.error({ err: sysErr }, '[SYSTEM MSG] member_joined (joinChannel) failed');
    }
    

    return res.json({ channelId, joined: true });
  } catch (err) {
    return handleError(res, err, "JOIN CHANNEL ERROR");
  }
};

exports.updateChannel = async (req, res) => {
  logger.debug('updateChannel invoked');
  try {
    const userId = req.user.sub;
    const channelId = req.params.id;
    const { name, description, isPrivate } = req.body || {};

    const channel = await Channel.findById(channelId);
    if (!channel) return res.status(404).json({ message: "Channel not found" });

    // The creator (or anyone who manages the channel), while still active in the workspace.
    const isCreator = String(channel.createdBy) === String(userId) && await activeRole(channel.workspace, userId);
    if (!isCreator && !(await canManage(channel, userId))) {
      return res.status(403).json({ message: "Only channel admins can update the channel" });
    }

    if (name !== undefined) {
      const checked = checkName(name);
      if (checked.error) return res.status(400).json({ message: checked.error });
      if (channel.isDefault && checked.value !== channel.name) return res.status(403).json({ message: "Cannot rename default channels" });
      channel.name = checked.value;
    }
    const checkedDescription = checkDescription(description);
    if (checkedDescription.error) return res.status(400).json({ message: checkedDescription.error });
    if (checkedDescription.value !== undefined) channel.description = checkedDescription.value;
    if (isPrivate !== undefined) {
      if (typeof isPrivate !== 'boolean') return res.status(400).json({ message: "isPrivate must be true or false" });
      if (channel.isDefault && isPrivate !== channel.isPrivate) return res.status(403).json({ message: "Cannot change privacy of default channels" });
      setPrivacy(channel, isPrivate);
    }

    try {
      await saveWithRetry(channel);
    } catch (saveErr) {
      if (isDuplicateName(saveErr)) return res.status(409).json({ message: DUPLICATE_NAME });
      throw saveErr;
    }

    const workspaceId = channel.workspace;
    const payload = { channelId: channel._id, name: channel.name, description: channel.description, isPrivate: channel.isPrivate, workspaceId };
    const io = req.app?.get("io");
    // A private channel's name and description are for its members only.
    if (io) io.to(channel.isPrivate ? `channel:${channel._id}` : `workspace_${workspaceId}`).emit("channel-updated", payload);

    return res.json({ channel: payload });
  } catch (err) {
    return handleError(res, err, "UPDATE CHANNEL ERROR");
  }
};

exports.getChannelMembers = async (req, res) => {
  try {
    const { id } = req.params;
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 50, 1), 200);
    const offset = Math.max(parseInt(req.query.offset) || 0, 0);
    if (!mongoose.Types.ObjectId.isValid(String(id))) return res.status(404).json({ message: "Channel not found" });

    const channel = await Channel.findById(id).select('workspace isPrivate isDefault members admins').lean();
    if (!channel || !(await canSeeChannel(channel, req.user.sub))) {
      return res.status(404).json({ message: "Channel not found" });
    }

    // Hydrate only the requested page: big channels hold thousands of members.
    const rows = (channel.members || []).filter(m => m.user);
    const total = rows.length;
    const page = rows.slice(offset, offset + limit);
    await hydrate(page, { user: { type: 'user', fields: ['username', 'profilePicture', 'email'] } });
    const admins = new Set((channel.admins || []).map(String));

    return res.json({
      members: page.filter(m => m.user?._id).map(m => ({
        _id: m.user._id,
        username: m.user.username,
        email: m.user.email,
        profilePicture: m.user.profilePicture,
        joinedAt: m.joinedAt,
        isAdmin: admins.has(String(m.user._id)),
      })),
      total,
      limit,
      offset,
      hasMore: offset + limit < total
    });
  } catch (err) {
    return handleError(res, err, "GET CHANNEL MEMBERS ERROR");
  }
};

exports.exitChannel = async (req, res) => {
  logger.debug('exitChannel invoked');
  try {
    const userId = req.user.sub;
    const channelId = req.params.id;

    const channel = await Channel.findById(channelId);
    if (!channel) {
      return res.status(404).json({ message: "Channel not found" });
    }

    
    if (channel.isDefault) {
      return res.status(403).json({
        message: "Cannot exit default channels",
        isDefault: true
      });
    }

    
    const isUserMember = channel.members.some(m => {
      const memberId = m.user?._id ? m.user._id.toString() : m.user.toString();
      return memberId === userId.toString();
    });

    if (!isUserMember) {
      return badRequest(res, "You are not a member of this channel");
    }

    
    
    if (channel.isOnlyAdmin(userId) && channel.members.length > 1) {
      return res.status(403).json({
        message: "You must assign another admin before exiting",
        requiresAdminAssignment: true
      });
    }

    
    const exitingUser = await identity.users.findById(userId);
    const username = exitingUser?.username || 'User';

    
    channel.members = channel.members.filter(m => {
      const memberId = m.user?._id ? m.user._id.toString() : m.user.toString();
      return memberId !== userId.toString();
    });

    
    channel.admins = channel.admins.filter(adminId => adminId.toString() !== userId.toString());

    
    if (channel.members.length === 0) {
      
      await Message.deleteMany({ channel: channelId });
      await channel.deleteOne();

      
      const io = req.app?.get("io");
      if (io) {
        io.to(`channel:${channelId}`).emit('channel-deleted', {
          channelId,
          channelName: channel.name,
          reason: 'empty'
        });
      }

      return res.json({
        message: "Successfully exited channel",
        channelDeleted: true
      });
    }

    await saveWithRetry(channel);
    // Left the channel: no live messages, no key copy.
    await require('../../modules/conversations/conversationRooms').evictFromChannel(req.app?.get("io"), channelId, userId);

    
    const systemMessage = await Message.create({
      channel: channelId,
      workspace: channel.workspace,
      type: 'system',
      systemEvent: 'member_left',
      sender: userId,
      systemData: {
        userId,
        userName: username,
        channelId,
        channelName: channel.name,
      },
    });

    
    const io = req.app?.get("io");
    if (io) {
      
      io.to(`channel:${channelId}`).emit('new-message', systemMessage);
      
      io.to(`channel:${channelId}`).emit('member-left', {
        channelId,
        userId,
        username,
      });
    }

    return res.json({
      message: "Successfully exited channel",
      systemMessage
    });
  } catch (err) {
    return handleError(res, err, "EXIT CHANNEL ERROR");
  }
};

exports.assignAdmin = async (req, res) => {
  try {
    const userId = req.user.sub;
    const channelId = req.params.id;
    const { userId: targetUserId } = req.body;

    if (!targetUserId) {
      return res.status(400).json({ message: "Target user ID is required" });
    }

    const channel = await Channel.findById(channelId);
    if (!channel) {
      return res.status(404).json({ message: "Channel not found" });
    }

    
    if (!await canManage(channel, userId)) {
      return res.status(403).json({ message: "Only channel admins or workspace owners can assign admins" });
    }

    
    const _isTargetMember = isMember(channel.members, targetUserId);

    if (!_isTargetMember) {
      return res.status(400).json({ message: "User is not a member of this channel" });
    }

    
    if (channel.isAdmin(targetUserId)) {
      return res.status(400).json({ message: "User is already an admin" });
    }

    
    channel.admins.push(targetUserId);
    await saveWithRetry(channel);

    
    const [requesterUser, targetUser] = await Promise.all([
      identity.users.findById(userId),
      identity.users.findById(targetUserId)
    ]);

    const requesterName = requesterUser?.username || 'Admin';
    const targetName = targetUser?.username || 'User';

    
    const systemMessage = await Message.create({
      channel: channelId,
      workspace: channel.workspace,
      type: 'system',
      systemEvent: 'admin_assigned',
      systemData: {
        assignerId: userId,
        assignerName: requesterName,
        assignedUserId: targetUserId,
        assignedUserName: targetName,
        assignedAt: new Date()
      },
      text: `${requesterName} assigned ${targetName} as channel admin`,
      sender: userId
    });

    
    const io = req.app?.get("io");
    if (io) {
      
      io.to(`channel:${channelId}`).emit('new-message', systemMessage);
      
      io.to(`channel:${channelId}`).emit('admin-assigned', {
        channelId,
        assignerId: userId,
        assignedUserId: targetUserId
      });
    }

    await recordAdminAction({
      userId, companyId: channel.company, action: 'channel.admin_assigned', category: 'permissions', severity: 'info',
      resourceType: 'Channel', resourceId: channel._id, resourceName: channel.name, details: { targetUserId }, req,
    });

    return res.json({
      message: "Admin assigned successfully",
      systemMessage
    });
  } catch (err) {
    return handleError(res, err, "ASSIGN ADMIN ERROR");
  }
};

exports.deleteChannel = async (req, res) => {
  try {
    const userId = req.user.sub;
    const channelId = req.params.id;

    const channel = await Channel.findById(channelId);
    if (!channel) {
      return res.status(404).json({ message: "Channel not found" });
    }

    
    if (channel.isDefault) {
      return res.status(403).json({ message: "Cannot delete default channels" });
    }

    
    if (!await canManage(channel, userId)) {
      return res.status(403).json({ message: "Only channel admins or workspace owners can delete channels" });
    }

    const channelName = channel.name;
    const workspaceId = channel.workspace;

    
    const deletedMessages = await Message.deleteMany({ channel: channelId });

    
    await channel.deleteOne();

    
    const io = req.app?.get("io");
    if (io) {
      io.to(`channel:${channelId}`).emit('channel-deleted', {
        channelId,
        channelName,
        workspaceId,
        deletedBy: userId,
        reason: 'admin_delete'
      });
    }

    await recordAdminAction({
      userId, companyId: channel.company, action: 'channel.deleted', category: 'permissions', severity: 'critical',
      resourceType: 'Channel', resourceId: channel._id, resourceName: channel.name, details: { deletedMessages: deletedMessages?.deletedCount ?? 0 }, req,
    });

    return res.json({
      message: "Channel deleted successfully",
      deletedMessages: deletedMessages.deletedCount
    });
  } catch (err) {
    return handleError(res, err, "DELETE CHANNEL ERROR");
  }
};

exports.getChannelDetails = async (req, res) => {
  try {
    const userId = req.user.sub;
    const channelId = req.params.id;

    const channel = await Channel.findById(channelId).lean();

    if (!channel) {
      return res.status(404).json({ message: "Channel not found" });
    }
    if (!(await activeRole(channel.workspace, userId))) {
      return forbidden(res, "You are not a member of this channel");
    }
    const CARD = { type: 'user', fields: ['username', 'profilePicture', 'email'] };
    await hydrate(channel, { createdBy: CARD, 'members.user': CARD, admins: CARD });
    channel.members = channel.members.filter(m => m.user);

    
    const isUserMember = channel.members.some(m => {
      const memberId = m.user?._id ? m.user._id.toString() : m.user.toString();
      return memberId === userId.toString();
    });

    if (!isUserMember) {
      return forbidden(res, "You are not a member of this channel");
    }

    
    const response = {
      id: channel._id,
      name: channel.name,
      description: channel.description,
      isPrivate: channel.isPrivate,
      isDefault: channel.isDefault,
      createdBy: channel.createdBy,
      createdAt: channel.createdAt,
      creatorName: channel.createdBy?.username || channel.createdBy?.firstName || 'Unknown',
      memberCount: channel.members.length,
      admins: channel.admins || [],
      broadcastMentions: channel.broadcastMentions || 'everyone',
      postingPolicy: channel.postingPolicy || 'everyone',
      members: channel.members.map(m => ({
        user: m.user,
        joinedAt: m.joinedAt
      }))
    };

    return res.json({ channel: response });
  } catch (err) {
    return handleError(res, err, "GET CHANNEL DETAILS ERROR");
  }
};

exports.updateChannelInfo = async (req, res) => {
  try {
    const userId = req.user.sub;
    const channelId = req.params.id;
    const { name, description } = req.body || {};
    if (name !== undefined && name !== null && name !== '') {
      const checked = checkName(name);
      if (checked.error) return res.status(400).json({ message: checked.error });
    }
    const checkedDescription = checkDescription(description);
    if (checkedDescription.error) return res.status(400).json({ message: checkedDescription.error });

    const channel = await Channel.findById(channelId);
    if (!channel) {
      return res.status(404).json({ message: "Channel not found" });
    }

    
    if (!await canManage(channel, userId)) {
      return res.status(403).json({ message: "Only channel admins or workspace owners can update channel info" });
    }

    
    if (channel.isDefault && typeof name === 'string' && name.trim() && name.trim().toLowerCase() !== channel.name) {
      return res.status(403).json({ message: "Cannot rename default channels" });
    }

    const oldName = channel.name;
    const oldDesc = channel.description;

    
    if (name && name.trim()) {
      channel.name = name.trim().toLowerCase();
    }
    if (checkedDescription.value !== undefined) {
      channel.description = checkedDescription.value;
    }

    try {
      await saveWithRetry(channel);
    } catch (saveErr) {
      if (isDuplicateName(saveErr)) return res.status(409).json({ message: DUPLICATE_NAME });
      throw saveErr;
    }

    const io = req.app?.get("io");
    const user = await identity.users.findById(userId);

    
    if (name && name.trim().toLowerCase() !== oldName) {
      const systemMsg = await Message.create({
        channel: channelId,
        workspace: channel.workspace,
        type: 'system',
        systemEvent: 'channel_renamed',
        sender: userId,
        systemData: {
          userId,
          userName: user?.username || 'Admin',
          oldName,
          newName: channel.name,
          channelId,
        },
      });
      if (io) io.to(`channel:${channelId}`).emit('new-message', systemMsg);
    }

    
    if (checkedDescription.value !== undefined && checkedDescription.value !== oldDesc) {
      const systemMsg = await Message.create({
        channel: channelId,
        workspace: channel.workspace,
        type: 'system',
        systemEvent: 'channel_desc_changed',
        sender: userId,
        systemData: {
          userId,
          userName: user?.username || 'Admin',
          oldDesc,
          newDesc: checkedDescription.value,
          channelId,
        },
      });
      if (io) io.to(`channel:${channelId}`).emit('new-message', systemMsg);
    }

    
    if (io) {
      io.to(`channel:${channelId}`).emit('channel-updated', {
        channelId,
        name: channel.name,
        description: channel.description
      });
    }

    return res.json({
      message: "Channel updated successfully",
      channel: {
        id: channel._id,
        name: channel.name,
        description: channel.description
      }
    });
  } catch (err) {
    return handleError(res, err, "UPDATE CHANNEL INFO ERROR");
  }
};

exports.demoteAdmin = async (req, res) => {
  try {
    const userId = req.user.sub;
    const channelId = req.params.id;
    const { userId: targetUserId } = req.body;

    if (!targetUserId) {
      return res.status(400).json({ message: "Target user ID is required" });
    }

    const channel = await Channel.findById(channelId);
    if (!channel) {
      return res.status(404).json({ message: "Channel not found" });
    }

    
    if (!await canManage(channel, userId)) {
      return res.status(403).json({ message: "Only channel admins or workspace owners can demote admins" });
    }

    
    if (String(channel.createdBy) === String(targetUserId)) {
      return res.status(403).json({ message: "Cannot demote the channel creator" });
    }

    
    if (!channel.isAdmin(targetUserId)) {
      return res.status(400).json({ message: "User is not an admin" });
    }

    
    if (String(userId) === String(targetUserId) && channel.admins.length === 1) {
      return res.status(403).json({ message: "Cannot demote yourself as the only admin" });
    }

    
    channel.admins = channel.admins.filter(adminId => adminId.toString() !== targetUserId.toString());
    await saveWithRetry(channel);

    
    const [requesterUser, targetUser] = await Promise.all([
      identity.users.findById(userId),
      identity.users.findById(targetUserId)
    ]);

    const requesterName = requesterUser?.username || 'Admin';
    const targetName = targetUser?.username || 'User';

    
    const systemMessage = await Message.create({
      channel: channelId,
      workspace: channel.workspace,
      type: 'system',
      systemEvent: 'admin_demoted',
      systemData: {
        demoterId: userId,
        demoterName: requesterName,
        demotedUserId: targetUserId,
        demotedUserName: targetName,
        demotedAt: new Date()
      },
      text: `${requesterName} removed ${targetName} as channel admin`,
      sender: userId
    });

    
    const io = req.app?.get("io");
    if (io) {
      
      io.to(`channel:${channelId}`).emit('new-message', systemMessage);
      
      io.to(`channel:${channelId}`).emit('admin-demoted', {
        channelId,
        demoterId: userId,
        demotedUserId: targetUserId
      });
    }

    await recordAdminAction({
      userId, companyId: channel.company, action: 'channel.admin_demoted', category: 'permissions', severity: 'info',
      resourceType: 'Channel', resourceId: channel._id, resourceName: channel.name, details: { targetUserId }, req,
    });

    return res.json({
      message: "Admin demoted successfully",
      systemMessage
    });
  } catch (err) {
    logger.error("DEMOTE ADMIN ERROR:", err);
    return res.status(500).json({ message: "Server error" });
  }
};

exports.removeMember = async (req, res) => {
  logger.info('🔄 [CHANNEL:MODULAR] Function invoked: removeMember');
  try {
    const userId = req.user.sub;
    const channelId = req.params.id;
    const { userId: targetUserId } = req.body;

    if (!targetUserId) {
      return res.status(400).json({ message: "Target user ID is required" });
    }

    const channel = await Channel.findById(channelId);
    if (!channel) {
      return res.status(404).json({ message: "Channel not found" });
    }

    
    if (!await canManage(channel, userId)) {
      return res.status(403).json({ message: "Only admins can remove members" });
    }
    // Default channels hold the whole workspace (new members are added, nobody leaves).
    if (channel.isDefault) return res.status(400).json({ message: "Everyone in the workspace is in default channels. Turn off 'Default channel' for this channel first." });

    
    if (String(channel.createdBy) === String(targetUserId)) {
      return res.status(403).json({ message: "Cannot remove the channel creator" });
    }

    
    const isMember = channel.members.some(m => {
      const memberId = m.user?._id ? m.user._id.toString() : m.user.toString();
      return memberId === targetUserId.toString();
    });

    if (!isMember) {
      return res.status(400).json({ message: "User is not a member of this channel" });
    }

    
    const targetUser = await identity.users.findById(targetUserId);
    const targetName = targetUser?.username || 'User';

    
    channel.members = channel.members.filter(m => {
      const memberId = m.user?._id ? m.user._id.toString() : m.user.toString();
      return memberId !== targetUserId.toString();
    });

    
    channel.admins = channel.admins.filter(adminId => adminId.toString() !== targetUserId.toString());

    await saveWithRetry(channel);
    // Gone from the channel: no live messages, no key copy.
    await require('../../modules/conversations/conversationRooms').evictFromChannel(req.app?.get("io"), channelId, targetUserId);

    
    const removerUser = await identity.users.findById(userId);
    const removerName = removerUser?.username || 'Admin';

    
    const systemMessage = await Message.create({
      channel: channelId,
      workspace: channel.workspace,
      type: 'system',
      systemEvent: 'member_removed',
      systemData: {
        removedById: userId,
        removedByUserId: userId,
        removedByName: removerName,
        removedUserId: targetUserId,
        removedUserName: targetName,
        removedAt: new Date()
      },
      text: `${removerName} removed ${targetName} from this channel`,
      sender: userId
    });

    
    const io = req.app?.get("io");
    if (io) {
      
      io.to(`channel:${channelId}`).emit('new-message', systemMessage);
      
      io.to(`channel:${channelId}`).emit('member-removed', {
        channelId,
        removerId: userId,
        removedUserId: targetUserId,
      });

      
      io.to(`user_${targetUserId}`).emit('removed-from-channel', {
        channelId,
        channelName: channel.name,
        removedBy: removerName
      });
    }

    await recordAdminAction({
      userId, companyId: channel.company, action: 'channel.member_removed', category: 'permissions', severity: 'warning',
      resourceType: 'Channel', resourceId: channel._id, resourceName: channel.name, details: { targetUserId }, req,
    });

    return res.json({
      message: "Member removed successfully",
      systemMessage
    });
  } catch (err) {
    logger.error("REMOVE MEMBER ERROR:", err);
    return res.status(500).json({ message: "Server error" });
  }
};

exports.toggleChannelPrivacy = async (req, res) => {
  try {
    const userId = req.user.sub;
    const channelId = req.params.id;
    const { isPrivate } = req.body || {};
    if (typeof isPrivate !== 'boolean') {
      return res.status(400).json({ message: "isPrivate (true or false) is required" });
    }

    const channel = await Channel.findById(channelId);
    if (!channel) {
      return res.status(404).json({ message: "Channel not found" });
    }

    
    
    if (!await canManage(channel, userId)) {
      return res.status(403).json({ message: "Only channel admins or workspace owners can change channel privacy" });
    }

    
    if (channel.isDefault) {
      return res.status(403).json({ message: "Cannot change privacy of default channels" });
    }

    const oldPrivacy = channel.isPrivate;
    if (oldPrivacy === isPrivate) {
      return res.json({ message: `Channel is already ${isPrivate ? 'Private' : 'Public'}`, channel: { id: channel._id, name: channel.name, isPrivate } });
    }
    setPrivacy(channel, isPrivate);
    await saveWithRetry(channel);

    
    const _user = await identity.users.findById(userId);
    await Message.create({
      channel: channelId,
      workspace: channel.workspace,
      type: 'system',
      systemEvent: 'channel_privacy_changed',
      systemData: {
        userId,
        oldPrivacy,
        newPrivacy: isPrivate
      },
      text: `Channel made ${isPrivate ? 'Private' : 'Public'}`,
      sender: userId
    });

    
    const io = req.app?.get("io");
    if (io) {
      io.to(`channel:${channelId}`).emit('channel-privacy-changed', {
        channelId,
        isPrivate: channel.isPrivate
      });
    }

    return res.json({
      message: `Channel is now ${isPrivate ? 'Private' : 'Public'}`,
      channel: {
        id: channel._id,
        name: channel.name,
        isPrivate: channel.isPrivate
      }
    });
  } catch (err) {
    logger.error("TOGGLE PRIVACY ERROR:", err);
    return res.status(500).json({ message: "Server error" });
  }
};

exports.clearChannelMessages = async (req, res) => {
  try {
    const userId = req.user.sub;
    const channelId = req.params.id;

    const channel = await Channel.findById(channelId);
    if (!channel) {
      return res.status(404).json({ message: "Channel not found" });
    }

    
    
    if (!await canManage(channel, userId)) {
      return res.status(403).json({ message: "Only channel admins or workspace owners can clear channel messages" });
    }

    
    const result = await Message.deleteMany({ channel: channelId });

    
    const user = await identity.users.findById(userId);
    const systemMsg = await Message.create({
      channel: channelId,
      workspace: channel.workspace,
      type: 'system',
      systemEvent: 'messages_cleared',
      sender: userId,
      systemData: {
        userId,
        userName: user?.username || 'Admin',
        channelId,
      },
    });

    
    const io = req.app?.get("io");
    if (io) {
      
      io.to(`channel:${channelId}`).emit('new-message', systemMsg);
      
      io.to(`channel:${channelId}`).emit('messages-cleared', {
        channelId,
        clearedBy: userId,
        clearedByName: user?.username || 'Admin',
        count: result.deletedCount
      });
    }

    return res.json({
      message: "All messages cleared successfully",
      deletedCount: result.deletedCount
    });
  } catch (err) {
    logger.error("CLEAR MESSAGES ERROR:", err);
    return res.status(500).json({ message: "Server error" });
  }
};

exports.joinChannelViaLink = async (req, res) => {
  try {
    const channelId = req.params.id;
    const userId = req.user?.sub;

    
    const channel = await Channel.findById(channelId);
    if (!channel) {

      return res.status(404).json({ message: "Channel not found" });
    }

    
    if (channel.isPrivate) {
      return res.status(403).json({ message: "Cannot join private channel via link" });
    }

    
    const workspace = await identity.workspaces.findById(channel.workspace);
    if (!workspace) return res.status(404).json({ message: "Workspace not found" });
    const isWorkspaceMember = workspace.members.some(m => String(m.user) === String(userId) && (m.status || 'active') === 'active');

    if (!isWorkspaceMember) {

      return res.status(403).json({
        message: "You must be a member of this workspace to join this channel",
        workspaceName: workspace.name
      });
    }

    
    const isChannelMember = channel.members.some(m => {
      const memberId = m.user ? m.user.toString() : m.toString();
      return memberId === userId.toString();
    });

    if (isChannelMember) {

      return res.json({
        message: "You are already a member of this channel",
        channel: {
          id: channel._id,
          name: channel.name,
          workspaceId: workspace._id
        }
      });
    }

    
    channel.members.push({
      user: userId,
      joinedAt: new Date()
    });

    
    const isChannelCreator = String(channel.createdBy) === String(userId);
    if (isChannelCreator && !channel.admins.some(adminId => String(adminId) === String(userId))) {
      channel.admins.push(userId);

    }

    await saveWithRetry(channel);

    
    try {
      const hasKeys = await conversationKeysService.hasConversationKeys(channelId, 'channel');

      if (hasKeys) {
        const distributed = await conversationKeysService.distributeKeyToNewMember(
          channelId,
          'channel',
          userId
        );

        if (distributed) {
          logger.info(`✅ [PHASE 4] Distributed conversation key for #${channel.name} to user ${userId}`);
        } else {
          logger.warn(`⚠️ [PHASE 4] Could not distribute key for #${channel.name} to user ${userId}`);
        }
      }
    } catch (keyError) {
      
      logger.error(`❌ [PHASE 4] Key distribution failed for #${channel.name}:`, keyError.message);
    }

    
    const io = req.app.get("io");
    if (io) {
      io.to(`workspace_${workspace._id}`).emit("channel-member-added", {
        channelId: channel._id,
        userId
      });
    }

    
    try {
      const joiner = await identity.users.findById(userId);
      const systemMsg = await Message.create({
        type: 'system',
        systemEvent: 'member_joined',
        sender: userId,
        channel: channel._id,
        workspace: workspace._id,
        systemData: {
          userId,
          userName: joiner?.username || 'Someone',
          channelId: channel._id,
          channelName: channel.name,
        },
      });
      if (io) io.to(`channel:${channel._id}`).emit('new-message', systemMsg);
    } catch (sysErr) {
      logger.error('[SYSTEM MSG] member_joined (joinChannelViaLink) failed:', sysErr);
    }
    

    return res.json({
      message: "Successfully joined channel",
      channel: {
        id: channel._id,
        name: channel.name,
        workspaceId: workspace._id
      }
    });
  } catch (err) {
    logger.error("JOIN CHANNEL VIA LINK ERROR:", err);
    return res.status(500).json({ message: "Server error" });
  }
};

exports.addTab = async (req, res) => {
  try {
    const userId = req.user.sub;
    const channelId = req.params.id;
    const { name, type = "canvas", content = "", coverColor = "#6366F1", emoji = "📄" } = req.body || {};

    const invalid = checkTabFields({ name, type, content, coverColor, emoji }, { requireName: true });
    if (invalid) return res.status(400).json({ message: invalid });

    const channel = await Channel.findById(channelId);
    if (!channel) return res.status(404).json({ message: "Channel not found" });

    if (!isMember(channel.members, userId) || !(await activeRole(channel.workspace, userId))) {
      return res.status(403).json({ message: "Not a member of this channel" });
    }

    
    if (channel.tabs && channel.tabs.length >= 5) {
      return res.status(400).json({ message: "Maximum 5 canvases allowed per channel" });
    }

    const newTab = {
      name: name.trim(),
      type,
      content,
      coverColor,
      emoji,
      lastEditedBy: userId,
      lastEditedAt: new Date(),
      createdBy: userId,
      createdAt: new Date()
    };

    channel.tabs.push(newTab);
    await saveWithRetry(channel);

    
    const createdTab = channel.tabs[channel.tabs.length - 1];

    const io = req.app?.get("io");
    if (io) {
      io.to(`channel:${channelId}`).emit("tab-added", {
        channelId,
        tab: createdTab
      });
    }

    return res.status(201).json({ tab: createdTab });
  } catch (err) {
    logger.error("ADD TAB ERROR:", err);
    return res.status(500).json({ message: "Server error" });
  }
};

exports.updateTab = async (req, res) => {
  try {
    const userId = req.user.sub;
    const { id: channelId, tabId } = req.params;
    const { name, content, drawingData, emoji, coverColor, wordCount } = req.body || {};
    const invalid = checkTabFields({ name, content, drawingData, emoji, coverColor, wordCount });
    if (invalid) return res.status(400).json({ message: invalid });

    const channel = await Channel.findById(channelId);
    if (!channel) return res.status(404).json({ message: "Channel not found" });

    const tab = channel.tabs.id(tabId);
    if (!tab) return res.status(404).json({ message: "Tab not found" });

    if (!isMember(channel.members, userId) || !(await activeRole(channel.workspace, userId))) {
      return res.status(403).json({ message: "Not a member of this channel" });
    }

    if (name !== undefined) tab.name = name.trim();
    if (content !== undefined) tab.content = content;
    if (drawingData !== undefined) tab.drawingData = drawingData;
    if (emoji !== undefined) tab.emoji = emoji;
    if (coverColor !== undefined) tab.coverColor = coverColor;
    if (wordCount !== undefined) tab.wordCount = wordCount;

    
    tab.lastEditedBy = userId;
    tab.lastEditedAt = new Date();

    await saveWithRetry(channel);

    
    const populatedChannel = await Channel.findById(channelId).select('tabs').lean();
    const populatedTab = (populatedChannel?.tabs || []).find(t => String(t._id) === String(tabId)) || null;
    if (populatedTab) await hydrate(populatedTab, { lastEditedBy: { type: 'user', fields: ['username', 'profilePicture'] } });

    const io = req.app?.get("io");
    if (io) {
      io.to(`channel:${channelId}`).emit("tab-updated", {
        channelId,
        tabId,
        name: tab.name,
        content: tab.content,
        drawingData: tab.drawingData,
        emoji: tab.emoji,
        coverColor: tab.coverColor,
        wordCount: tab.wordCount,
        lastEditedBy: populatedTab?.lastEditedBy || null,
        lastEditedAt: tab.lastEditedAt,
        updatedBy: userId
      });
    }

    return res.json({ tab: populatedTab || tab });
  } catch (err) {
    logger.error("UPDATE TAB ERROR:", err);
    return res.status(500).json({ message: "Server error" });
  }
};

exports.deleteTab = async (req, res) => {
  try {
    const userId = req.user.sub;
    const { id: channelId, tabId } = req.params;

    const channel = await Channel.findById(channelId);
    if (!channel) return res.status(404).json({ message: "Channel not found" });

    
    const tab = channel.tabs.id(tabId);
    if (!tab) return res.status(404).json({ message: "Tab not found" });

    
    const isCreator = String(tab.createdBy) === String(userId) && await activeRole(channel.workspace, userId);
    if (!isCreator && !(await canManage(channel, userId))) {
      return res.status(403).json({ message: "Not authorized to delete this tab" });
    }

    channel.tabs.pull(tabId);
    await saveWithRetry(channel);

    const io = req.app?.get("io");
    if (io) {
      io.to(`channel:${channelId}`).emit("tab-deleted", {
        channelId,
        tabId
      });
    }

    return res.json({ message: "Tab deleted", tabId });
  } catch (err) {
    logger.error("DELETE TAB ERROR:", err);
    return res.status(500).json({ message: "Server error" });
  }
};

exports.getTabs = async (req, res) => {
  try {
    const userId = req.user.sub;
    const channelId = req.params.id;

    const channel = await Channel.findById(channelId).select("tabs members isPrivate isDefault workspace");
    if (!channel) return res.status(404).json({ message: "Channel not found" });

    if (!(await canSeeChannel(channel, userId))) {
      return res.status(403).json({ message: "Not authorized" });
    }

    return res.json({ tabs: channel.tabs || [] });
  } catch (err) {
    logger.error("GET TABS ERROR:", err);
    return res.status(500).json({ message: "Server error" });
  }
};

exports.joinDiscoverableChannel = async (req, res) => {
  logger.info('🔄 [CHANNEL:MODULAR] Function invoked: joinDiscoverableChannel');
  try {
    const { id: channelId } = req.params;
    const userId = req.user.sub;

    
    const channel = await Channel.findById(channelId);
    if (!channel) {
      return res.status(404).json({ message: "Channel not found" });
    }

    
    if (channel.isPrivate) {
      logger.info(`❌ [CHANNEL:JOIN_DISCOVERABLE] Rejected: Channel ${channelId} is private`);
      return res.status(403).json({
        message: "Cannot join private channels without invitation",
        code: "CHANNEL_PRIVATE"
      });
    }


    
    const workspace = await identity.workspaces.findById(channel.workspace);
    if (!workspace) {
      return res.status(404).json({ message: "Workspace not found" });
    }

    const isWorkspaceMember = workspace.members.some(m => {
      const memberId = m.user?._id ? m.user._id.toString() : m.user.toString();
      return memberId === userId.toString() && (m.status || 'active') === 'active';
    });

    if (!isWorkspaceMember) {
      logger.info(`❌ [CHANNEL:JOIN_DISCOVERABLE] Rejected: User ${userId} not a workspace member`);
      return res.status(403).json({
        message: "You must be a workspace member to join this channel",
        code: "NOT_WORKSPACE_MEMBER"
      });
    }

    
    const isChannelMember = channel.members.some(m => {
      const memberId = m.user ? m.user.toString() : m.toString();
      return memberId === userId.toString();
    });

    if (isChannelMember) {
      logger.info(`⚠️ [CHANNEL:JOIN_DISCOVERABLE] User ${userId} already a member of channel ${channelId}`);
      return res.status(400).json({
        message: "You are already a member of this channel",
        code: "ALREADY_MEMBER"
      });
    }

    
    logger.info(`✅ [CHANNEL:JOIN_DISCOVERABLE] Adding user ${userId} to channel ${channelId}`);

    channel.members.push({
      user: new mongoose.Types.ObjectId(userId),
      joinedAt: new Date()
    });

    await saveWithRetry(channel);

    
    
    try {
      await conversationKeysService.distributeKeyToNewMember(
        channelId,
        'channel',
        userId
      );
      logger.info(`✅ [CHANNEL:JOIN_DISCOVERABLE] Distributed key to user ${userId} for channel ${channelId}`);
    } catch (keyError) {
      logger.error(`❌ [CHANNEL:JOIN_DISCOVERABLE] Key distribution failed:`, keyError.message);
      
    }

    
    

    
    
    try {
      const joiner = await identity.users.findById(userId);
      const systemMsg = await Message.create({
        type: 'system',
        systemEvent: 'member_joined',
        sender: userId,
        channel: channel._id,
        workspace: channel.workspace,
        systemData: {
          userId,
          userName: joiner?.username || 'Someone',
          channelId,
          channelName: channel.name,
        },
      });
      const ioInst = req.app?.get('io');
      if (ioInst) ioInst.to(`channel:${channelId}`).emit('new-message', systemMsg);
    } catch (sysErr) {
      logger.error('[SYSTEM MSG] member_joined (joinDiscoverableChannel) failed:', sysErr);
    }
    

    return res.json({
      message: "Successfully joined channel",
      channelId,
      channelName: channel.name
    });

  } catch (err) {
    logger.error("JOIN DISCOVERABLE CHANNEL ERROR:", err);
    return res.status(500).json({ message: "Server error" });
  }
};
