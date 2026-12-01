'use strict';

/** Email checks stay fast on hostile input and behave as the old patterns did on real ones. */

const { isEmail, emailDomain } = require('../email');

test('ordinary addresses', () => {
    expect(isEmail('ana@example.com')).toBe(true);
    expect(isEmail('a.b+c@sub.example.co.uk')).toBe(true);
    expect(isEmail('no-at.example.com')).toBe(false);
    expect(isEmail('a@b')).toBe(false);
    expect(isEmail('a b@example.com')).toBe(false);
    expect(isEmail(undefined)).toBe(false);
    expect(emailDomain('Ana@Example.COM')).toBe('example.com');
    expect(emailDomain('nobody')).toBeNull();
    expect(emailDomain('trailing@')).toBeNull();
});

test('hostile input is refused in milliseconds (it used to take 8-15 s)', () => {
    const t = Date.now();
    expect(isEmail(`a@${'a.'.repeat(50000)}@`)).toBe(false);
    expect(isEmail(`${'x'.repeat(250)}@example.com`)).toBe(false);
    emailDomain(`${'@'.repeat(100000)}\n`);
    expect(Date.now() - t).toBeLessThan(200);
});
