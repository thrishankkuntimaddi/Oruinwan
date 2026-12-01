'use strict';

/**
 * The sign-up forms ask "is this name / email / phone free?" as people type. Unlimited, those
 * endpoints let anyone test lists of addresses to find who has an account. One shared budget per
 * IP (these are used before sign-in): 120 checks per 10 minutes, far above a real sign-up.
 */
const { userRateLimit } = require('./userRateLimit');

// Strict in production, generous elsewhere (local use and the browser tests share one IP), as authRateLimits.
const prod = process.env.NODE_ENV === 'production';
module.exports = userRateLimit({ windowMs: 10 * 60 * 1000, max: prod ? 120 : 2000, message: 'Too many checks. Wait a few minutes and try again.' });
