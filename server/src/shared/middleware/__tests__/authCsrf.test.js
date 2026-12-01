'use strict';

/**
 * The sign-in cookie is sent by browsers on cross-site requests (SameSite=None in production).
 * A data-changing request authenticated by that cookie alone must come from our own pages.
 */

process.env.ACCESS_TOKEN_SECRET = 'test-access-secret';
process.env.REFRESH_TOKEN_SECRET = 'test-refresh-secret';
process.env.FRONTEND_URL = 'https://app.example.com';

const mockFindByHash = jest.fn();
jest.mock('../../../identity', () => ({ users: { findByRefreshTokenHash: (...a) => mockFindByHash(...a) } }));
jest.mock('../../../features/devices/devices.service', () => ({ isRequestDeviceRevoked: jest.fn(async () => false) }));

const jwt = require('jsonwebtoken');
const requireAuth = require('../auth');
const { crossSiteCookieWrite } = requireAuth;

function req(method, headers = {}) {
    const h = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
    return { method, headers: h, get: (n) => h[n.toLowerCase()], cookies: {} };
}

describe('crossSiteCookieWrite', () => {
    test('a POST from another site is refused, including a sandboxed (null) origin', () => {
        expect(crossSiteCookieWrite(req('POST', { origin: 'https://evil.example', host: 'api.example.com' }))).toBe(true);
        expect(crossSiteCookieWrite(req('DELETE', { origin: 'null', host: 'api.example.com' }))).toBe(true);
        expect(crossSiteCookieWrite(req('POST', { referer: 'https://evil.example/page', host: 'api.example.com' }))).toBe(true);
    });
    test('our web app, pages this server hosts, native apps and reads pass', () => {
        expect(crossSiteCookieWrite(req('POST', { origin: 'https://app.example.com', host: 'api.example.com' }))).toBe(false);
        expect(crossSiteCookieWrite(req('POST', { origin: 'https://api.example.com', host: 'api.example.com' }))).toBe(false);
        expect(crossSiteCookieWrite(req('POST', { host: 'api.example.com' }))).toBe(false);
        expect(crossSiteCookieWrite(req('GET', { origin: 'https://evil.example', host: 'api.example.com' }))).toBe(false);
    });
});

test('requireAuth refuses a forged cookie-only POST before looking up the session', async () => {
    const r = req('POST', { origin: 'https://evil.example', host: 'api.example.com' });
    r.cookies = { jwt: jwt.sign({ sub: 'u1' }, process.env.REFRESH_TOKEN_SECRET) };
    const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } };
    let passed = false;
    await requireAuth(r, res, () => { passed = true; });
    expect(passed).toBe(false);
    expect(res.statusCode).toBe(403);
    expect(res.body.code).toBe('CROSS_SITE_REQUEST');
    expect(mockFindByHash).not.toHaveBeenCalled();
});

test('a request carrying its own access token is unaffected by Origin', async () => {
    const token = jwt.sign({ sub: 'u1' }, process.env.ACCESS_TOKEN_SECRET, { expiresIn: '5m' });
    const r = req('POST', { origin: 'https://evil.example', authorization: `Bearer ${token}` });
    const res = { status() { return this; }, json() { return this; } };
    let passed = false;
    await requireAuth(r, res, () => { passed = true; });
    expect(passed).toBe(true);
});
