'use strict';

/** Operator keys ($ne, $gt, ...) are removed from query strings too, on Express 5. */

const express = require('express');
const { sanitizeInput } = require('../validate');

async function query(parser, qs) {
    const app = express();
    if (parser) app.set('query parser', parser);
    app.use(sanitizeInput);
    app.get('/t', (req, res) => res.json(req.query));
    const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
    try {
        const res = await fetch(`http://127.0.0.1:${server.address().port}/t?${qs}`);
        return await res.json();
    } finally { server.close(); }
}

test('with the extended parser, nested operators are stripped', async () => {
    expect(await query('extended', 'status[$ne]=done&name=x')).toEqual({ status: {}, name: 'x' });
});

test('with the default parser, values stay plain strings', async () => {
    expect(await query(null, 'status[$ne]=done&name=x')).toEqual({ 'status[$ne]': 'done', name: 'x' });
});
