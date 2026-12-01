'use strict';

/** The API-wide ceiling counts per person (verified token), else per IP; health is exempt. */

process.env.ACCESS_TOKEN_SECRET = 'test-access-secret';
const http = require('http');
const express = require('express');
const jwt = require('jsonwebtoken');
const { apiRateLimit, keyOf, PER_MINUTE } = require('../apiRateLimit');

test('the key is the verified person, else the IP (a forged token counts against its IP)', () => {
    const good = jwt.sign({ sub: 'u1' }, process.env.ACCESS_TOKEN_SECRET);
    const forged = jwt.sign({ sub: 'u2' }, 'wrong-secret');
    expect(keyOf({ headers: { authorization: `Bearer ${good}` }, ip: '1.2.3.4' })).toBe('u:u1');
    expect(keyOf({ headers: { authorization: `Bearer ${forged}` }, ip: '1.2.3.4' })).toMatch(/^ip:/);
    expect(keyOf({ headers: {}, ip: '1.2.3.4' })).toMatch(/^ip:/);
});

test('in production the ceiling answers 429 after PER_MINUTE requests; health is never limited', async () => {
    const app = express();
    app.use('/api', apiRateLimit({ NODE_ENV: 'production' }));
    app.get('/api/x', (req, res) => res.json({ ok: true }));
    app.get('/api/health', (req, res) => res.json({ ok: true }));
    const server = await new Promise((r) => { const s = http.createServer(app).listen(0, () => r(s)); });
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
        let last;
        for (let i = 0; i <= PER_MINUTE; i += 1) last = await fetch(`${base}/api/x`);
        expect(last.status).toBe(429);
        expect((await fetch(`${base}/api/health`)).status).toBe(200);
    } finally { server.close(); }
}, 60000);
