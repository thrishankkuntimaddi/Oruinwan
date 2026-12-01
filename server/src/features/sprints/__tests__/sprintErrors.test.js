'use strict';

/** An unexpected error never reaches the client as its internal text in production. */

const http = require('http');
const express = require('express');

jest.mock('../../../shared/middleware/auth', () => (req, _res, next) => { req.user = { sub: 'u1' }; next(); });
jest.mock('../sprints.service', () => ({ getSprints: jest.fn() }));
const service = require('../sprints.service');

let server;
let base;
const env = process.env.NODE_ENV;
beforeAll((done) => {
    process.env.NODE_ENV = 'production';
    const app = express();
    app.use('/api/sprints', require('../sprints.routes'));
    server = http.createServer(app).listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; done(); });
});
afterAll((done) => { process.env.NODE_ENV = env; server.close(done); });

test('a database error answers 500 with the generic message; a 403 keeps its own', async () => {
    service.getSprints.mockRejectedValueOnce(new Error('E11000 duplicate key error collection: oruinwan.sprints index: secret_idx'));
    let res = await fetch(`${base}/api/sprints?workspaceId=w1`);
    expect(res.status).toBe(500);
    expect((await res.json()).message).not.toMatch(/E11000|oruinwan\.sprints/);

    service.getSprints.mockRejectedValueOnce(Object.assign(new Error('Access denied'), { statusCode: 403 }));
    res = await fetch(`${base}/api/sprints?workspaceId=w1`);
    expect(res.status).toBe(403);
    expect((await res.json()).message).toBe('Access denied');
});
