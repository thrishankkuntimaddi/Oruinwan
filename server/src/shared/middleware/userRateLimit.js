'use strict';

const { rateLimit, ipKeyGenerator } = require('express-rate-limit');

/**
 * Per signed-in user (per IP before sign-in) request limit, for endpoints that are expensive
 * to serve: search fans out to several collections, exports read a whole workspace.
 * Same shape as the link-preview and support limiters.
 */
function userRateLimit({ windowMs, max, message }) {
    return rateLimit({
        windowMs,
        max,
        keyGenerator: (req) => req.user?.sub ?? ipKeyGenerator(req),
        standardHeaders: true,
        legacyHeaders: false,
        message: { message, code: 'RATE_LIMITED' },
    });
}

module.exports = { userRateLimit };
