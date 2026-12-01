'use strict';

/**
 * Live file changes reach only people who may see the file: the workspace for an ordinary
 * file; for a restricted one its owner, the people it is shared with and its own room.
 */

jest.mock('../files.service', () => ({ updateFile: jest.fn() }));
jest.mock('../../../modules/uploads/upload.controller', () => ({ upload: { single: () => (_req, _res, next) => next() } }));

const filesService = require('../files.service');
const ctrl = require('../files.controller');

function run(file) {
    filesService.updateFile.mockResolvedValue({ file });
    const sent = [];
    const req = {
        user: { sub: 'owner' }, params: { id: 'f1' }, body: { name: 'Plan.pdf' },
        io: { to: (rooms) => ({ emit: (event, payload) => sent.push({ rooms: [].concat(rooms).sort(), event, payload }) }) },
    };
    const res = { status() { return this; }, json() { return this; } };
    return ctrl.updateFile(req, res).then(() => sent);
}

test('an ordinary file: the workspace and the file room', async () => {
    const sent = await run({ _id: 'f1', workspaceId: 'w1', access: 'workspace', createdBy: 'owner' });
    expect(sent).toEqual([expect.objectContaining({ rooms: ['file:f1', 'workspace:w1'], event: 'file:updated' })]);
});

test('a restricted file: never the workspace room, only its owner and the people it is shared with', async () => {
    const sent = await run({ _id: 'f1', workspaceId: 'w1', access: 'restricted', createdBy: 'owner', permissions: [{ user: 'ana', role: 'view' }, { user: { _id: 'ben' }, role: 'edit' }] });
    expect(sent).toEqual([expect.objectContaining({ rooms: ['file:f1', 'user:ana', 'user:ben', 'user:owner'], event: 'file:updated' })]);
});
