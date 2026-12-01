'use strict';

/**
 * Refuses a request body that carries a MongoDB operator as a key ({"email": {"$ne": null}},
 * or a[$gt]= in a form). Handlers pass body fields into MongoDB filters in many places; an
 * object where a string was expected would turn an equality check into "anything". No app
 * sends keys starting with "$", so these requests are refused with 400 before any handler.
 *
 * Third-party webhooks are left alone: their bodies are signed as sent and are not ours to
 * reshape (their handlers read known fields only).
 */

const SKIP = [/^\/api\/billing\/webhook\//, /^\/api\/v2\/integrations\/(webhook|hooks)\//, /^\/api\/scim\//];
const MAX_DEPTH = 40;

function hasOperatorKey(value, depth = 0) {
    if (!value || typeof value !== 'object' || depth > MAX_DEPTH) return false;
    if (Array.isArray(value)) return value.some((v) => hasOperatorKey(v, depth + 1));
    for (const key of Object.keys(value)) {
        if (key.startsWith('$')) return true;
        if (hasOperatorKey(value[key], depth + 1)) return true;
    }
    return false;
}

function rejectOperatorKeys(req, res, next) {
    if (SKIP.some((rx) => rx.test(req.path || req.url || ''))) return next();
    if (hasOperatorKey(req.body)) {
        return res.status(400).json({ message: 'Invalid request: field names may not start with "$"', code: 'OPERATOR_KEY' });
    }
    return next();
}

module.exports = rejectOperatorKeys;
module.exports.hasOperatorKey = hasOperatorKey;
