const logger = require('../../utils/logger');
const jwt = require('jsonwebtoken');

/** Room every socket of one device joins, so revoking that device can drop them. */
const deviceRoom = (userId, deviceId) => `device:${userId}:${deviceId}`;

/** The device id a handshake carries: auth.deviceId (apps), X-Device-Id, or the device cookie (browsers). */
function handshakeDeviceId(socket) {
  const devices = require('../features/devices/devices.service');
  const hs = socket.handshake || {};
  const cookies = {};
  for (const part of String(hs.headers?.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) cookies[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return devices.deviceIdFrom({ headers: hs.headers || {}, cookies }, hs.auth?.deviceId);
}

function registerSocketAuth(io) {
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      if (!token) {
        logger.info('❌ Socket auth: No token provided');
        return next(new Error('No token'));
      }

      const decoded = jwt.verify(token, process.env.ACCESS_TOKEN_SECRET);
      const deviceId = handshakeDeviceId(socket);

      // A device signed out from Devices may still hold an unexpired access token.
      if (deviceId) {
        const devices = require('../features/devices/devices.service');
        const req = { headers: { 'x-device-id': deviceId }, cookies: {} };
        // Database unreachable: let the (short-lived) token through rather than sign the app out.
        const revoked = await devices.isRequestDeviceRevoked(req, decoded.sub).catch((e) => {
          logger.warn({ err: e.message }, 'Socket auth: device check unavailable');
          return false;
        });
        if (revoked) {
          const refused = new Error('Device has been revoked');
          refused.data = { code: 'DEVICE_REVOKED' };
          return next(refused);
        }
      }

      socket.user = { id: decoded.sub, deviceId: deviceId || null };
      if (deviceId) socket.join(deviceRoom(decoded.sub, deviceId));
      next();
    } catch (err) {
      logger.error('❌ Socket auth error:', err.name, '-', err.message);
      if (err.name === 'TokenExpiredError') {
        const expired = new Error('Token expired');
        expired.data = { code: 'TOKEN_EXPIRED' };
        return next(expired);
      }
      const failed = new Error('Authentication failed');
      failed.data = { code: 'TOKEN_INVALID' };
      next(failed);
    }
  });
}

/** Drop every live socket of one device (after it is revoked). Never throws. */
function disconnectDevice(userId, deviceId) {
  try {
    const io = require('./getIO').getIO();
    if (io && userId && deviceId) io.in(deviceRoom(String(userId), deviceId)).disconnectSockets(true);
  } catch (err) {
    logger.warn({ err: err.message }, 'disconnectDevice failed');
  }
}

module.exports = registerSocketAuth;
module.exports.disconnectDevice = disconnectDevice;
module.exports.deviceRoom = deviceRoom;
