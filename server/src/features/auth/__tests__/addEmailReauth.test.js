'use strict';

// A verified address can reset the password, so adding one needs proof of identity.
process.env.ACCESS_TOKEN_SECRET = process.env.ACCESS_TOKEN_SECRET || 'test-access-secret';
process.env.REFRESH_TOKEN_SECRET = process.env.REFRESH_TOKEN_SECRET || 'test-refresh-secret';

jest.mock('../reauth', () => ({ confirmIdentity: jest.fn() }));
jest.mock('../../../identity/queries/auth', () => ({ userDocs: { findById: jest.fn() }, emailTaken: jest.fn(), invites: {} }));
jest.mock('../../../identity', () => ({ users: {}, companies: {} }));

const { confirmIdentity } = require('../reauth');
const { userDocs } = require('../../../identity/queries/auth');
const { addEmail } = require('../auth.controller');

function call(body) {
  const res = { statusCode: 200, body: null, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } };
  return addEmail({ user: { sub: 'u1' }, body, headers: {} }, res).then(() => res);
}

test.each(['PASSWORD_REQUIRED', 'WRONG_PASSWORD', 'REAUTH_REQUIRED'])('%s stops it before anything changes', async (code) => {
  confirmIdentity.mockRejectedValueOnce(Object.assign(new Error('no'), { status: 403, code }));
  const res = await call({ email: 'thief@evil.io' });
  expect(res.statusCode).toBe(403);
  expect(res.body.code).toBe(code);
  expect(userDocs.findById).not.toHaveBeenCalled();
});
