'use strict';

/**
 * A ceiling on every /api request, far above real use, so one script can't flood the server.
 * Counted per signed-in person (from a verified access token: a forged one counts against its
 * IP), else per IP, so an office behind one address isn't limited as a group. Strict only in
 * production; local development and the browser tests are not limited.
 */
const jwt = require('jsonwebtoken');
const { rateLimit, ipKeyGenerator } = require('express-rate-limit');

const PER_MINUTE = 900;

function keyOf(req) {
    const auth = req.headers?.authorization;
    if (auth && auth.startsWith('Bearer ') && process.env.ACCESS_TOKEN_SECRET) {
        try {
            const { sub } = jwt.verify(auth.slice(7), process.env.ACCESS_TOKEN_SECRET);
            if (sub) return `u:${sub}`;
        } catch { /* expired or forged: count by IP */ }
    }
    return `ip:${ipKeyGenerator(req.ip || '')}`;
}

function apiRateLimit(env = process.env) {
    const prod = env.NODE_ENV === 'production';
    return rateLimit({
        windowMs: 60 * 1000,
        max: prod ? PER_MINUTE : 100000,
        keyGenerator: keyOf,
        skip: (req) => req.path === '/health' || req.path.startsWith('/health/'),
        standardHeaders: true,
        legacyHeaders: false,
        message: { message: 'Too many requests. Slow down and try again in a minute.', code: 'RATE_LIMITED' },
    });
}

module.exports = { apiRateLimit, keyOf, PER_MINUTE };
