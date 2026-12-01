'use strict';

/**
 * Proof that the person at the keyboard is the account holder, for actions that cannot be
 * undone (erasing or deactivating the account). A valid session alone is not enough: a
 * stolen session or a borrowed unlocked device would do.
 *
 *  - An account with a password: the request carries it ({ password }) and it must match.
 *  - An account that signs in only through Google or SSO has no password to give: it must
 *    have signed in (started a session) in the last 15 minutes. Refreshing a session keeps
 *    its start time, so only a real sign-in, which needs the Google/SSO account, counts.
 *
 * Throws { status: 403, code } with PASSWORD_REQUIRED, WRONG_PASSWORD or REAUTH_REQUIRED (403,
 * not 401: a 401 tells the apps their session ended).
 */

const bcrypt = require('bcryptjs');

const RECENT_SIGN_IN_S = 15 * 60;

const fail = (code, message) => Object.assign(new Error(message), { status: 403, code });

function hasPassword(user) {
    const hash = user?.passwordHash;
    if (!hash || typeof hash !== 'string' || !hash.startsWith('$2')) return false;
    if (user.authProvider && user.authProvider !== 'local' && !user.passwordSetAt) return false;
    return true;
}

async function confirmIdentity(req, { now = Date.now() } = {}) {
    const { userDocs } = require('../../identity/queries/auth');
    const user = await userDocs.findById(req.user?.sub);
    if (!user) throw Object.assign(new Error('User not found'), { status: 404 });
    if (hasPassword(user)) {
        const password = typeof req.body?.password === 'string' ? req.body.password : '';
        if (!password) throw fail('PASSWORD_REQUIRED', 'Enter your password to confirm');
        if (!(await bcrypt.compare(password, user.passwordHash))) throw fail('WRONG_PASSWORD', 'That password is not right');
        return user;
    }
    const sessions = await require('../../identity').users.listRefreshTokens(user._id);
    const latest = Math.max(0, ...(sessions || []).map((r) => new Date(r.started_at || 0).getTime()));
    if ((now - latest) / 1000 > RECENT_SIGN_IN_S) {
        throw fail('REAUTH_REQUIRED', 'For your security, sign out and sign in again, then try once more');
    }
    return user;
}

module.exports = { confirmIdentity, hasPassword, RECENT_SIGN_IN_S };
