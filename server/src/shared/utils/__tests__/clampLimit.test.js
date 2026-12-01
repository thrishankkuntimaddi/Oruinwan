'use strict';

const { clampLimit } = require('../clampLimit');

test('a page size is a whole number from 1 to the maximum, otherwise the default', () => {
    expect(clampLimit('25')).toBe(25);
    expect(clampLimit('1000000', { max: 200 })).toBe(200);
    expect(clampLimit('abc', { def: 30 })).toBe(30);
    expect(clampLimit(undefined, { def: 30 })).toBe(30);
    expect(clampLimit('0', { def: 30 })).toBe(30);
    expect(clampLimit('-5', { def: 30 })).toBe(30);
    expect(clampLimit({ $gt: 1 }, { def: 30 })).toBe(30);
});
