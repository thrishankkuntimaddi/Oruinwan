'use strict';

/**
 * Route guard for actions that cannot be undone or that hand over control (erase a
 * workspace, give its ownership away): the caller proves they are the account holder with
 * their password, or a recent sign-in for Google/SSO-only accounts (features/auth/reauth.js).
 * Refusals are 403 with PASSWORD_REQUIRED / WRONG_PASSWORD / REAUTH_REQUIRED.
 */
async function requireReauth(req, res, next) {
    try {
        await require('../../features/auth/reauth').confirmIdentity(req);
        return next();
    } catch (err) {
        if (err.status) return res.status(err.status).json({ message: err.message, ...(err.code ? { code: err.code } : {}) });
        return next(err);
    }
}

module.exports = requireReauth;
