'use strict';

/**
 * /api/chat keeps only reset-unread. The old list routes are gone: the public-channel list
 * returned every tenant's public channels (with members) to any signed-in user, and the chat
 * list scanned every message.
 */

const http = require('http');
const express = require('express');

jest.mock('../../../shared/middleware/auth', () => (req, _res, next) => { req.user = { sub: 'u1' }; next(); });
jest.mock('../chatlist.controller', () => ({ resetUnread: (req, res) => res.json({ success: true }) }));

let server;
let base;
beforeAll((done) => {
    const app = express();
    app.use(express.json());
    app.use('/api/chat', require('../chatlist.routes'));
    server = http.createServer(app).listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; done(); });
});
afterAll((done) => { server.close(done); });

test.each([
    ['GET', '/api/chat/channels/public'],
    ['GET', '/api/chat/list'],
    ['GET', '/api/chat/channels'],
    ['GET', '/api/chat/contacts'],
    ['POST', '/api/chat/channel/create'],
    ['POST', '/api/chat/channel/join'],
])('%s %s no longer exists', async (method, path) => {
    const res = await fetch(base + path, { method });
    expect(res.status).toBe(404);
});

test('reset-unread is still there', async () => {
    const res = await fetch(`${base}/api/chat/reset-unread`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    expect(res.status).toBe(200);
});
