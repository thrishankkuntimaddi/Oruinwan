'use strict';

jest.mock('../../../features/auth/reauth', () => ({ confirmIdentity: jest.fn() }));
const { confirmIdentity } = require('../../../features/auth/reauth');
const requireReauth = require('../requireReauth');

function run() {
  const res = { statusCode: 200, body: null, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } };
  const next = jest.fn();
  return requireReauth({ user: { sub: 'u1' }, body: {} }, res, next).then(() => ({ res, next }));
}

test('without proof the action never runs', async () => {
  confirmIdentity.mockRejectedValueOnce(Object.assign(new Error('Enter your password to confirm'), { status: 403, code: 'PASSWORD_REQUIRED' }));
  const { res, next } = await run();
  expect(res.statusCode).toBe(403);
  expect(res.body.code).toBe('PASSWORD_REQUIRED');
  expect(next).not.toHaveBeenCalled();
});

test('with proof it continues; an unexpected error goes to the error handler', async () => {
  confirmIdentity.mockResolvedValueOnce({ _id: 'u1' });
  expect((await run()).next).toHaveBeenCalledWith();
  confirmIdentity.mockRejectedValueOnce(new Error('db down'));
  expect((await run()).next).toHaveBeenCalledWith(expect.any(Error));
});
