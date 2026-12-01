'use strict';

/**
 * A page size from a query string: a whole number from 1 to `max`, otherwise `def`.
 * Every list that takes ?limit= goes through this, so a request can neither load a whole
 * collection (?limit=1000000) nor fail on ?limit=abc (NaN reached MongoDB as a limit).
 */
function clampLimit(value, { def = 50, max = 100 } = {}) {
    const n = parseInt(value, 10);
    if (!Number.isFinite(n) || n < 1) return def;
    return Math.min(n, max);
}

module.exports = { clampLimit };
