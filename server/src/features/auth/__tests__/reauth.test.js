'use strict';

/** Erasing the account needs the password (or, without one, a sign-in in the last 15 minutes). */

const bcrypt = require('bcryptjs');

let mockUser;
let mockSessions;
jest.mock('../../../identity/queries/auth', () => ({ userDocs: { findById: jest.fn(async () => mockUser) } }));
jest.mock('../../../identity', () => ({ users: { listRefreshTokens: jest.fn(async () => mockSessions) } }));

const { confirmIdentity } = require('../reauth');

const NOW = Date.parse('2026-12-01T12:00:00Z');
const req = (body = {}) => ({ user: { sub: 'u1' }, body });

describe('an account with a password', () => {
  beforeAll(async () => { mockUser = { _id: 'u1', passwordHash: await bcrypt.hash('Right-Pass1', 4), authProvider: 'local' }; });

  test('must send it, and it must match', async () => {
    await expect(confirmIdentity(req(), { now: NOW })).rejects.toMatchObject({ status: 403, code: 'PASSWORD_REQUIRED' });
    await expect(confirmIdentity(req({ password: 'wrong' }), { now: NOW })).rejects.toMatchObject({ status: 403, code: 'WRONG_PASSWORD' });
    await expect(confirmIdentity(req({ password: 'Right-Pass1' }), { now: NOW })).resolves.toMatchObject({ _id: 'u1' });
  });
});

describe('a Google-only account (no password of its own)', () => {
  beforeAll(() => { mockUser = { _id: 'u1', passwordHash: '$2b$10$placeholder', authProvider: 'google' }; });

  test('a sign-in in the last 15 minutes is enough', async () => {
    mockSessions = [{ started_at: new Date(NOW - 3 * 3600e3) }, { started_at: new Date(NOW - 5 * 60e3) }];
    await expect(confirmIdentity(req(), { now: NOW })).resolves.toBeTruthy();
  });

  test('an older session (even if refreshed since) is not', async () => {
    mockSessions = [{ started_at: new Date(NOW - 3 * 3600e3) }];
    await expect(confirmIdentity(req(), { now: NOW })).rejects.toMatchObject({ status: 403, code: 'REAUTH_REQUIRED' });
  });
});
