'use strict';

/** Note attachments (notes/<workspaceId>/…) open for ACTIVE members only, like the rest of the workspace. */

jest.mock('../../../identity', () => ({ workspaces: { findById: jest.fn() }, users: { findById: jest.fn() } }));
jest.mock('../../../features/files/files.service', () => ({ canReadLibraryObject: jest.fn().mockResolvedValue(null) }));

const identity = require('../../../identity');
const { canAccessFile } = require('../upload.access');

const WS = 'a'.repeat(24);
const USER = 'b'.repeat(24);
const PATH = `notes/${WS}/2026-09-28/1b2c3d4e-aaaa-bbbb-cccc-111122223333.png`;
const withStatus = (status) => ({ _id: WS, members: [{ user: USER, ...(status ? { status } : {}) }] });

test.each([
  ['active', true],
  [undefined, true],
  ['suspended', false],
  ['removed', false],
])('a %s member: %s', async (status, allowed) => {
  identity.workspaces.findById.mockResolvedValue(withStatus(status));
  await expect(canAccessFile(PATH, USER, {})).resolves.toBe(allowed);
});
