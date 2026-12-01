'use strict';

/**
 * Outbound requests to user-supplied addresses connect only to public addresses, decided at
 * connect time (so a name that re-resolves to an internal address is still refused).
 */

const http = require('http');
const axios = require('axios');

let server;
let port;
const env = process.env.NODE_ENV;
beforeAll((done) => {
    server = http.createServer((req, res) => res.end('inside')).listen(0, '127.0.0.1', () => { port = server.address().port; done(); });
});
afterAll((done) => { process.env.NODE_ENV = env; server.close(done); });
afterEach(() => { process.env.NODE_ENV = env; });

const agents = () => require('../publicAgents');

test('in production a name resolving to loopback is refused at connect time (axios and fetch)', async () => {
    process.env.NODE_ENV = 'production';
    const { httpAgent, httpsAgent, publicFetch } = agents();
    await expect(axios.get(`http://localhost:${port}/`, { httpAgent, httpsAgent, timeout: 3000 }))
        .rejects.toMatchObject({ code: 'EADDRBLOCKED' });
    await expect(publicFetch(`http://localhost:${port}/`)).rejects.toThrow();
});

test('outside production loopback stays reachable (local development and tests)', async () => {
    process.env.NODE_ENV = 'test';
    const { httpAgent, publicFetch } = agents();
    const res = await axios.get(`http://localhost:${port}/`, { httpAgent, timeout: 3000 });
    expect(res.data).toBe('inside');
    expect(await (await publicFetch(`http://localhost:${port}/`)).text()).toBe('inside');
});

test('private and link-local addresses are always blocked; public ones pass', () => {
    process.env.NODE_ENV = 'test';
    const { blockedAddress } = agents();
    for (const a of ['10.0.0.5', '169.254.169.254', '192.168.1.1', '172.16.0.1', 'fd00::1', '::ffff:10.0.0.1']) {
        expect(blockedAddress(a)).toBe(true);
    }
    expect(blockedAddress('8.8.8.8')).toBe(false);
    expect(blockedAddress('127.0.0.1')).toBe(false);
    process.env.NODE_ENV = 'production';
    expect(blockedAddress('127.0.0.1')).toBe(true);
});
