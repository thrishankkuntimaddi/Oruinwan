'use strict';

/**
 * Outbound requests to addresses users supply (link previews, webhooks, connectors) are checked
 * before sending, but the HTTP client used to resolve the name again when connecting, so a DNS
 * server could answer "public" for the check and "internal" for the connection (DNS rebinding).
 * These agents resolve once, at connect time, and refuse to connect to any private, loopback,
 * link-local or reserved address. Outside production, loopback stays allowed (local dev, tests).
 */

const dns = require('dns');
const http = require('http');
const https = require('https');
const net = require('net');

function isLoopback(addr) {
    const a = String(addr).toLowerCase();
    return a === '::1' || /^127\./.test(a) || /^::ffff:127\./.test(a);
}

function blockedAddress(addr) {
    const { isPrivateIP } = require('../../modules/linkPreview/linkPreview.service');
    if (!isPrivateIP(addr)) return false;
    return !(process.env.NODE_ENV !== 'production' && isLoopback(addr));
}

/** A dns.lookup replacement for net/tls connections that never yields a private address. */
function publicLookup(hostname, options, callback) {
    if (typeof options === 'function') { callback = options; options = {}; }
    const opts = typeof options === 'number' ? { family: options } : { ...(options || {}) };
    dns.lookup(hostname, { ...opts, all: true }, (err, addresses) => {
        if (err) return callback(err);
        const list = (addresses || []).filter((a) => net.isIP(a.address));
        if (!list.length) return callback(Object.assign(new Error(`No address for ${hostname}`), { code: 'ENOTFOUND' }));
        if (list.some((a) => blockedAddress(a.address))) {
            return callback(Object.assign(new Error('Blocked: the address is on a private network'), { code: 'EADDRBLOCKED', blocked: true }));
        }
        if (opts.all) return callback(null, list);
        return callback(null, list[0].address, list[0].family);
    });
}

const httpAgent = new http.Agent({ lookup: publicLookup, keepAlive: false });
const httpsAgent = new https.Agent({ lookup: publicLookup, keepAlive: false });

let dispatcher;
/** An undici dispatcher with the same rule, for fetch-style callers. */
function publicDispatcher() {
    if (!dispatcher) {
        const { Agent } = require('undici');
        dispatcher = new Agent({ connect: { lookup: publicLookup } });
    }
    return dispatcher;
}

/** fetch() whose connections only reach public addresses. */
function publicFetch(url, init = {}) {
    return require('undici').fetch(url, { ...init, dispatcher: publicDispatcher() });
}

module.exports = { publicLookup, httpAgent, httpsAgent, publicDispatcher, publicFetch, blockedAddress };
