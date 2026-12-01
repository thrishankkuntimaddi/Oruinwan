'use strict';

const http = require('http');
const express = require('express');
const { userRateLimit } = require('../userRateLimit');

let server;
let base;
beforeAll((done) => {
    const app = express();
    app.use((req, _res, next) => { req.user = { sub: req.headers['x-user'] }; next(); });
    app.get('/search', userRateLimit({ windowMs: 60_000, max: 60, message: 'slow down' }), (_req, res) => res.json({ ok: true }));
    server = http.createServer(app).listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; done(); });
});
afterAll((done) => { server.close(done); });

test('one person gets 60 searches a minute; someone else is not affected', async () => {
    const get = (user) => fetch(`${base}/search`, { headers: { 'x-user': user } }).then((r) => r.status);
    for (let i = 0; i < 60; i++) expect(await get('ana')).toBe(200);
    expect(await get('ana')).toBe(429);
    expect(await get('ben')).toBe(200);
});
