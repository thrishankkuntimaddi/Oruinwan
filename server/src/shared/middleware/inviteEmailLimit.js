'use strict';

/**
 * One budget across every endpoint that emails an invitation (workspace invites and resends,
 * company onboarding and resends, employee invites): 60 requests an hour per person. With
 * at most 50 addresses per request, one account can't turn the invite flow into a mailer.
 */
const { userRateLimit } = require('./userRateLimit');

module.exports = userRateLimit({ windowMs: 60 * 60 * 1000, max: 60, message: 'Too many invitations sent. Try again in a little while.' });
