'use strict';

const rejectOperatorKeys = require('../rejectOperatorKeys');

function run(body, path = '/api/auth/login') {
    let status = null;
    let nextCalled = false;
    const res = { status(c) { status = c; return this; }, json() { return this; } };
    rejectOperatorKeys({ body, path }, res, () => { nextCalled = true; });
    return { status, nextCalled };
}

test.each([
    [{ email: { $ne: null }, password: 'x' }],
    [{ filter: [{ ok: 1 }, { nested: { deep: { $gt: '' } } }] }],
    [{ $where: 'sleep(1000)' }],
])('refuses operator keys anywhere in the body: %j', (body) => {
    expect(run(body)).toEqual({ status: 400, nextCalled: false });
});

test('ordinary bodies pass, including text containing "$"', () => {
    expect(run({ email: 'a@b.c', note: 'costs $5', items: [{ price: '$1' }] })).toEqual({ status: null, nextCalled: true });
    expect(run(undefined)).toEqual({ status: null, nextCalled: true });
});

test('signed third-party webhooks are left alone', () => {
    expect(run({ $odd: 1 }, '/api/billing/webhook/razorpay').nextCalled).toBe(true);
    expect(run({ $odd: 1 }, '/api/v2/integrations/webhook/github').nextCalled).toBe(true);
});
