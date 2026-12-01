const logger = require('../../../utils/logger');
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const identity = require("../../identity");

/**
 * CSRF guard for cookie-only authentication: a state-changing request whose Origin (or, without
 * one, Referer) is a site other than ours. Browsers always send Origin on cross-site POSTs;
 * requests with neither header (native apps, servers) are not browser forgeries.
 */
function crossSiteCookieWrite(req) {
  const method = String(req.method || 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return false;
  const get = (h) => (typeof req.get === 'function' ? req.get(h) : req.headers?.[h.toLowerCase()]);
  const { originOf, isAllowedOrigin } = require('../allowedOrigins');
  const raw = get('origin');
  if (raw === 'null') return true; // sandboxed frames and data: pages
  const origin = raw ? originOf(raw) : (get('referer') ? originOf(get('referer')) : null);
  if (!raw && !get('referer')) return false;
  if (!origin) return true;
  if (isAllowedOrigin(origin)) return false;
  // Pages this server hosts itself (the web app and /m/ on the same host).
  try { return new URL(origin).host !== String(get('host') || ''); } catch { return true; }
}

module.exports = async function requireAuth(req, res, next) {
  try {
    let accessToken;

    
    const authHeader = req.headers.authorization;
    if (authHeader?.startsWith("Bearer ")) {
      accessToken = authHeader.split(" ")[1];
    }

    
    const refreshToken = req.cookies?.jwt;

    
    if (accessToken) {
      try {
        const payload = jwt.verify(accessToken, process.env.ACCESS_TOKEN_SECRET);
        req.user = payload;

        
        const deviceId = req.headers['x-device-id'];
        if (deviceId) {
          const deviceSessionService = require('../../services/deviceSession.service');
          const status = await deviceSessionService.sessionStatus(payload.sub, deviceId);

          // The database could not be asked: refuse this request, but don't sign the device out.
          if (status === 'unknown') {
            return res.status(503).json({ message: 'Could not check your session. Please try again.', code: 'SESSION_CHECK_UNAVAILABLE' });
          }

          if (status === 'revoked') {
            
            try {
              const securityAudit = require('../../services/securityAudit.service');
              securityAudit.logSecurityEvent({
                userId: payload.sub,
                eventType: 'DEVICE_REVOKED_ACCESS_BLOCKED',
                req,
                metadata: { deviceId }
              });
            } catch (_auditError) {
              
            }

            return res.status(403).json({
              message: 'Device has been revoked',
              code: 'DEVICE_REVOKED'
            });
          }

          
          deviceSessionService.updateSessionActivity(payload.sub, deviceId);

          
          req.deviceId = deviceId;
        }

        return next();
      } catch (err) {
        
        
        
        if (err.name !== 'TokenExpiredError') {
          return res.status(401).json({ message: 'Invalid access token', code: 'TOKEN_INVALID' });
        }
        // Expired access token with nothing to refresh from (native clients
        // refresh explicitly): tell the client exactly why, not "No token".
        if (!refreshToken) {
          return res.status(401).json({ message: 'Access token expired', code: 'TOKEN_EXPIRED' });
        }
      }
    }

    
    if (refreshToken) {
      // The cookie is sent by the browser on its own (SameSite=None in production), so a
      // request it alone authenticates must come from our own pages when it changes anything.
      if (crossSiteCookieWrite(req)) {
        return res.status(403).json({ message: 'This request came from another site', code: 'CROSS_SITE_REQUEST' });
      }
      try {
        const _decoded = jwt.verify(refreshToken, process.env.REFRESH_TOKEN_SECRET);

        
        const refreshHash = crypto
          .createHash("sha256")
          .update(refreshToken)
          .digest("hex");

        const user = await identity.users.findByRefreshTokenHash(refreshHash);

        if (!user) {
          return res.status(401).json({ message: "Invalid refresh token", code: 'REFRESH_INVALID' });
        }

        
        const tokenEntry = user.refreshToken;
        if (!tokenEntry || new Date(tokenEntry.expiresAt) < new Date()) {
          return res.status(401).json({ message: "Refresh token expired", code: 'REFRESH_EXPIRED' });
        }

        // Same rule as POST /auth/refresh: a device signed out from Devices cannot mint tokens.
        if (await require('../../features/devices/devices.service').isRequestDeviceRevoked(req, user._id)) {
          return res.status(403).json({ message: 'Device has been revoked', code: 'DEVICE_REVOKED' });
        }

        // Same claims as generateAccessToken in auth.controller.
        const newAccess = jwt.sign(
          { sub: String(user._id), roles: user.roles, companyRole: user.companyRole || null },
          process.env.ACCESS_TOKEN_SECRET,
          { expiresIn: "15m" }
        );

        
        req.user = jwt.verify(newAccess, process.env.ACCESS_TOKEN_SECRET);

        
        res.setHeader("x-access-token", newAccess);

        return next();

      } catch (err) {
        
        
        if (err.name === 'TokenExpiredError') {
          
          return res.status(401).json({ message: 'Refresh token expired', code: 'REFRESH_EXPIRED' });
        }
        if (err.name === 'JsonWebTokenError') {
          
          
          return res.status(403).json({ message: 'Invalid token signature' });
        }
        
        
        logger.error('AUTH MIDDLEWARE CATCH (refresh path):', err);
        return res.status(500).json({ message: 'Server error during authentication' });
      }
    }

    return res.status(401).json({ message: "No token", code: 'NO_TOKEN' });

  } catch (err) {
    logger.error("AUTH MIDDLEWARE ERROR:", err);
    return res.status(500).json({ message: "Server error" });
  }
};

module.exports.crossSiteCookieWrite = crossSiteCookieWrite;
