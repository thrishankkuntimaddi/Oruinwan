'use strict';

/** A push token belongs to one app install: registering it for one account removes it from any other. */

const http = require('http');
const express = require('express');

jest.mock('../../../shared/middleware/auth', () => (req, _res, next) => { req.user = { sub: req.headers['x-user'] }; next(); });
jest.mock('../../../shared/postgres', () => ({ query: jest.fn(async () => ({ rowCount: 1 })) }));
jest.mock('../../../identity', () => ({
  users: {
    findById: jest.fn(async () => ({ deviceTokens: [] })),
    update: jest.fn(async () => ({})),
  },
}));

const { query } = require('../../../shared/postgres');
const identity = require('../../../identity');

let server;
let base;
beforeAll((done) => {
  const app = express();
  app.use(express.json());
  app.use('/api/push', require('../../../../routes/push.routes'));
  server = http.createServer(app).listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; done(); });
});
afterAll((done) => { server.close(done); });

test('registering a token for B takes it away from every other account', async () => {
  const token = 'fcm-token-of-the-shared-phone-0123456789';
  const res = await fetch(`${base}/api/push/register`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-user': 'userB' },
    body: JSON.stringify({ token, platform: 'android' }),
  });
  expect(res.status).toBe(200);
  expect(identity.users.update).toHaveBeenCalledWith('userB', { deviceTokens: [expect.objectContaining({ token })] });
  const [sql, params] = query.mock.calls[0];
  expect(sql).toMatch(/UPDATE users SET device_tokens/);
  expect(sql).toMatch(/WHERE id <> \$2/);
  expect(params).toEqual([token, 'userB']);
});
