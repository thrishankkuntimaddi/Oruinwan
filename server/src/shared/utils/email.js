'use strict';

/**
 * Email checks that stay fast on hostile input. The old pattern /^[^\s@]+@[^\s@]+\.[^\s@]+$/
 * backtracks quadratically, and /@(.+)$/ worse: a 100 KB string blocked the server for 8–15
 * seconds. An address is at most 254 characters, so longer input is refused before any regex,
 * and the domain is read without one.
 */
const MAX_EMAIL = 254;
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isEmail(value) {
    const s = typeof value === 'string' ? value : '';
    return s.length > 0 && s.length <= MAX_EMAIL && EMAIL_SHAPE.test(s);
}

/** The part after the first "@", lower-cased; null when there is none (as /@(.+)$/ did). */
function emailDomain(value) {
    const s = String(value || '').slice(0, MAX_EMAIL + 1);
    const at = s.indexOf('@');
    if (at < 0) return null;
    const rest = s.slice(at + 1).split('\n')[0];
    return rest ? rest.toLowerCase() : null;
}

module.exports = { isEmail, emailDomain, MAX_EMAIL };
