'use strict';

/** Bulk requests are bounded: invites (each sends an email), channel members, note shares. */

jest.mock('../../../identity', () => ({ workspaces: { findById: jest.fn() }, users: { findById: jest.fn() } }));

const identity = require('../../../identity');

function res() {
    const r = { statusCode: 200, body: null };
    r.status = (c) => { r.statusCode = c; return r; };
    r.json = (b) => { r.body = b; return r; };
    return r;
}

test('inviting more than 50 addresses at once is refused before anything is looked up or sent', async () => {
    const { inviteToWorkspace } = require('../workspace.controller');
    const emails = Array.from({ length: 51 }, (_, i) => `p${i}@example.com`);
    const r = res();
    await inviteToWorkspace({ params: { workspaceId: '64b000000000000000000001' }, body: { emails, inviteType: 'email' }, user: { sub: 'u1' } }, r);
    expect(r.statusCode).toBe(400);
    expect(r.body.message).toMatch(/at most 50/);
    expect(identity.workspaces.findById).not.toHaveBeenCalled();
});

test('sharing a note with more than 200 people is refused', () => {
    const validator = require('../../notes/notes.validator');
    const ids = Array.from({ length: 201 }, (_, i) => `64b0000000000000000${String(i).padStart(5, '0')}`);
    const out = validator.validateShareNote({ userIds: ids });
    expect(out.valid).toBe(false);
    expect(out.errors.join(' ')).toMatch(/200/);
});
