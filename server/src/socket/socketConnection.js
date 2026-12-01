const identity = require('../identity');
const logger = require('../../utils/logger');
const registerChatHandlers = require('./chatHandlers');
const presenceService = require('../features/presence/presence.service');

/** The DM rooms this socket is in (joined on connect for active workspaces, and as DMs start). */
const dmRoomsOf = (rooms) => [...(rooms || [])].filter((r) => typeof r === 'string' && r.startsWith('dm:'));

/**
 * Emit a presence change only to sockets that share a tenant/conversation with the user:
 * the company room (`company_<id>`) and the DM rooms this socket joined. No database read:
 * presence changes are the most frequent socket event, and the joined rooms are exactly the
 * DMs of workspaces the person still belongs to (a DM in a workspace they left is not told).
 */
function emitStatusChanged(io, companyId, dmRooms, payload) {
  const rooms = [...dmRooms];
  if (companyId && companyRoomIsSmall(companyId)) rooms.push(`company_${companyId}`);
  if (rooms.length > 0) io.to(rooms).emit('user-status-changed', payload);
}

/**
 * Up to PRESENCE_COMPANY_ROOM_MAX people (default 1000), every status change goes to the whole
 * company, so everyone's lists show live dots. Above that, telling everyone about everyone grows
 * with the square of the company, so changes go only to the person's DMs; other people see
 * presence when their lists load. The size is counted once and remembered for 10 minutes.
 */
const companySizes = new Map(); // companyId -> { size, at }
const COMPANY_SIZE_TTL_MS = 10 * 60 * 1000;
function companyRoomIsSmall(companyId) {
  const max = Number(process.env.PRESENCE_COMPANY_ROOM_MAX) || 1000;
  const key = String(companyId);
  const known = companySizes.get(key);
  if (!known || Date.now() - known.at > COMPANY_SIZE_TTL_MS) {
    // Count in the background; until it is known, assume small (the old behaviour).
    if (!known || !known.pending) {
      companySizes.set(key, { ...(known || { size: 0 }), at: known?.at || 0, pending: true });
      require('../identity/queries/org').users.count({ companyId: key })
        .then((size) => companySizes.set(key, { size, at: Date.now() }))
        .catch(() => companySizes.set(key, { ...(known || { size: 0 }), at: Date.now() }));
    }
    if (!known) return true;
  }
  return known.size <= max;
}

function registerSocketConnection(io) {
  io.on('connection', (socket) => {
    const socketUserId = socket.user.id;
    logger.debug({ userId: socketUserId }, 'Socket connected');

    // Mutable per-socket state filled in by the async bootstrap below.
    let userCompanyId = null;

    // ── Register every listener synchronously, BEFORE any await, so that a socket that
    //    drops during bootstrap still runs its disconnect cleanup. ──
    socket.join(`user:${socketUserId}`);
    socket.join(`user-support:${socketUserId}`);

    // Everyone who shares a DM (and the company) hears every change, not only "active":
    // without the offline/away broadcast their apps kept showing a green dot.
    let announced = 'active'; // what this socket last told others (skip repeats)
    const announce = (status) => {
      if (announced === status) return undefined;
      announced = status;
      return emitStatusChanged(io, userCompanyId, dmRoomsOf(socket.rooms), { userId: socketUserId, status });
    };
    // Rooms are gone by 'disconnect': keep the last list to announce "offline" to.
    let lastDmRooms = [];
    socket.on('disconnecting', () => { lastDmRooms = dmRoomsOf(socket.rooms); });
    socket.on('user:idle', () => {
      presenceService.setIdle(io, socketUserId, userCompanyId).then(() => announce('away')).catch(() => {});
    });

    socket.on('user:active', () => {
      presenceService.setOnline(io, socketUserId, socket.id, userCompanyId).then(() => announce('active')).catch(() => {});
    });

    socket.on('disconnect', () => {
      presenceService.setOffline(io, socketUserId, socket.id, userCompanyId)
        .then((offline) => offline && emitStatusChanged(io, userCompanyId, lastDmRooms, { userId: socketUserId, status: 'offline' }))
        .catch(() => {});
      logger.debug({ userId: socketUserId }, 'Socket disconnected');
    });

    registerChatHandlers(io, socket);
    // What this tab shows (notifications skip push for active web users).
    require('../modules/notifications/viewingPresence').registerViewingHandlers(socket, socketUserId);

    // ── Async bootstrap ──
    (async () => {
      let dbUser = null;
      try {
        dbUser = await identity.users.findById(socketUserId);
      } catch (err) {
        logger.error({ err }, 'Error loading user for socket bootstrap');
      }

      // The socket may have disconnected while we were awaiting; do not resurrect presence.
      if (!socket.connected) return;

      userCompanyId = dbUser?.companyId?.toString() || null;

      try {
        await presenceService.setOnline(io, socketUserId, socket.id, userCompanyId);
        // After the conversation rooms are joined, so "online" reaches every DM.
        await socket.data.roomsReady;
        if (socket.connected) emitStatusChanged(io, userCompanyId, dmRoomsOf(socket.rooms), { userId: socketUserId, status: 'active' });
      } catch (err) {
        logger.error({ err }, 'Error setting user online (presence)');
      }

      if (dbUser?.roles?.includes('platform-admin') || dbUser?.roles?.includes('oruinwan_admin')) {
        socket.join('platform-admins');
        logger.debug(`[SUPPORT] Platform admin ${socketUserId} joined platform-admins room`);
      }
    })();
  });
}

module.exports = registerSocketConnection;
module.exports._companySizes = companySizes;
