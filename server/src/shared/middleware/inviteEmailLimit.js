'use strict';

/**
 * One budget across every endpoint that emails an invitation (workspace invites and resends,
 * company onboarding and resends, employee invites): 60 requests an hour per person. With
 * at most 50 addresses per request, one account can't turn the invite flow into a mailer.
 */
const { userRateLimit } = require('./userRateLimit');

// Strict in production, generous elsewhere (local use and the browser tests), as authRateLimits.
const prod = process.env.NODE_ENV === 'production';
module.exports = userRateLimit({ windowMs: 60 * 60 * 1000, max: prod ? 60 : 1000, message: 'Too many invitations sent. Try again in a little while.' });
