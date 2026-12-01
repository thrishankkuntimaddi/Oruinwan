'use strict';

/** A whiteboard page is saved whole, so its size is bounded and each stroke must be an object. */

jest.mock('../../../shared/middleware/auth', () => (req, _res, next) => next());

const { checkStrokes } = require('../collaboration.routes');

test('ordinary strokes pass', () => {
    expect(checkStrokes([{ tool: 'pen', color: '#000', width: 2, points: [{ x: 1, y: 2 }] }])).toBeNull();
    expect(checkStrokes([])).toBeNull();
});

test('not an array, or a stroke that is not an object, is a 400', () => {
    expect(checkStrokes('x')).toMatchObject({ status: 400 });
    expect(checkStrokes([{ tool: 'pen' }, 'oops'])).toMatchObject({ status: 400 });
    expect(checkStrokes([[1, 2]])).toMatchObject({ status: 400 });
});

test('too many strokes, or too many bytes, is a 413', () => {
    expect(checkStrokes(Array.from({ length: 20001 }, () => ({})))).toMatchObject({ status: 413 });
    expect(checkStrokes([{ tool: 'pen', blob: 'x'.repeat(9 * 1024 * 1024) }])).toMatchObject({ status: 413 });
});

describe('brainstorm notes', () => {
    const { checkItemFields } = require('../collaboration.routes');
    test('ordinary notes pass', () => {
        expect(checkItemFields({ text: 'Idea', position: { x: 10, y: 20 }, color: '#FBBF24' })).toBeNull();
        expect(checkItemFields({ position: { x: '5', y: '6' } })).toBeNull();
    });
    test('over-long text, an odd colour or a non-numeric position is refused', () => {
        expect(checkItemFields({ text: 'x'.repeat(2001) })).toMatch(/2000/);
        expect(checkItemFields({ color: { $gt: '' } })).toMatch(/color/);
        expect(checkItemFields({ color: 'x'.repeat(40) })).toMatch(/color/);
        expect(checkItemFields({ position: { x: 'left', y: 1 } })).toMatch(/position/);
    });
});
