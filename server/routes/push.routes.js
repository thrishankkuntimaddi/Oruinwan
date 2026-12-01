'use strict';
const logger = require('../utils/logger');

const express = require('express');
const router = express.Router();
const identity = require('../src/identity');

const requireAuth = require('../src/shared/middleware/auth');

// Whether this server can deliver push notifications, per platform (the app hides the option otherwise).
router.get('/status', requireAuth, (req, res) => {
  res.json(require('../src/features/push/push.service').isConfigured());
});

// 'web': a browser's Web Push subscription (JSON), from the phone app's interface on the website.
const PLATFORMS = ['android', 'ios', 'web'];
const MAX_TOKENS_PER_USER = 10;

/** Remove this push token from every other account's device list. */
async function releaseTokenFromOthers(token, userId) {
  await require('../src/shared/postgres').query(
    `UPDATE users SET device_tokens = COALESCE((SELECT jsonb_agg(t) FROM jsonb_array_elements(device_tokens) t WHERE t->>'token' <> $1), '[]'::jsonb)
     WHERE id <> $2 AND jsonb_typeof(device_tokens) = 'array' AND device_tokens @> jsonb_build_array(jsonb_build_object('token', $1::text))`,
    [token, String(userId)]
  );
}

router.post('/register', requireAuth, async (req, res) => {
  try {
    const { token, platform } = req.body || {};
    if (typeof token !== 'string' || token.length < 20 || token.length > 4096) return res.status(400).json({ error: 'token is required' });
    if (!PLATFORMS.includes(platform)) return res.status(400).json({ error: `platform must be one of: ${PLATFORMS.join(', ')}` });

    const userId = req.user.sub || req.user._id || req.user.id;

    // One entry per token: drop any existing one, then add it with a fresh registeredAt.
    const user = await identity.users.findById(userId, { withSecrets: true });
    if (!user) return res.status(404).json({ error: 'User not found' });
    const tokens = (Array.isArray(user.deviceTokens) ? user.deviceTokens : []).filter((t) => t.token !== token);
    // deviceId ties the token to a device session so revoking the device removes it (/api/v2/devices).
    const rawDeviceId = req.headers['x-device-id'] || req.body?.deviceId;
    const deviceId = typeof rawDeviceId === 'string' && rawDeviceId.length <= 256 ? rawDeviceId : undefined;
    // decrypts: the app decrypts message pushes itself (Android 3.4+), so it may get data-only ones.
    const decrypts = req.body?.decrypts === true;
    tokens.push({ token, platform, registeredAt: new Date(), ...(deviceId ? { deviceId } : {}), ...(decrypts ? { decrypts: true } : {}) });
    // Keep the newest few: old phones that never unregistered shouldn't pile up.
    await identity.users.update(userId, { deviceTokens: tokens.slice(-MAX_TOKENS_PER_USER) });
    // A push token belongs to one app install. When it signs in as someone else (a shared or
    // handed-over phone whose previous account never unregistered), the previous account must
    // stop sending its notifications here.
    await releaseTokenFromOthers(token, userId);

    res.json({ success: true, message: 'Device token registered' });
  } catch (err) {
    logger.error('[Push] Register error:', err.message);
    res.status(500).json({ error: 'Failed to register device token' });
  }
});

router.post('/unregister', requireAuth, async (req, res) => {
  try {
    const { token } = req.body;
    if (!token) return res.status(400).json({ error: 'token is required' });

    const userId = req.user.sub || req.user._id || req.user.id;

    const user = await identity.users.findById(userId, { withSecrets: true });
    if (user) {
      const tokens = (Array.isArray(user.deviceTokens) ? user.deviceTokens : []).filter((t) => t.token !== token);
      await identity.users.update(userId, { deviceTokens: tokens });
    }

    res.json({ success: true, message: 'Device token removed' });
  } catch (err) {
    logger.error('[Push] Unregister error:', err.message);
    res.status(500).json({ error: 'Failed to remove device token' });
  }
});

module.exports = router;
