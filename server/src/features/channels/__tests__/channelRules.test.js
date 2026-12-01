'use strict';

/**
 * Channel rules:
 *  - members (with emails) of a channel are visible only to people who can see the channel;
 *  - channel admins lose their rights once suspended from the workspace;
 *  - names, descriptions, privacy and canvas tabs are checked before they are saved.
 */

const oid = (c) => String(c).repeat(24).slice(0, 24);
const ANA = oid('a'); // active member, channel admin
const BEN = oid('b'); // suspended member, channel admin
const OUT = oid('c'); // not in the workspace
const CAT = oid('f'); // active member, not in the channel
const WS = oid('d');
const CH = oid('e');

jest.mock('../channel.model.js', () => ({ findById: jest.fn(), find: jest.fn(), create: jest.fn() }));
jest.mock('../../../modules/messages/message.model.js', () => ({
    create: jest.fn(async (d) => ({ ...d, _id: 'sys' })),
    deleteMany: jest.fn(async () => ({ deletedCount: 3 })),
}));
jest.mock('../../../identity', () => ({
    workspaces: { findById: jest.fn() },
    users: { findById: jest.fn().mockResolvedValue({ username: 'ana' }) },
}));
jest.mock('../../../identity/hydrate', () => ({
    hydrate: jest.fn(async (docs) => {
        for (const d of [].concat(docs)) if (d.user && typeof d.user === 'string') d.user = { _id: d.user, username: `u${d.user[0]}`, email: `${d.user[0]}@x.io` };
        return docs;
    }),
}));
jest.mock('../../../../utils/mongooseRetry', () => ({ saveWithRetry: jest.fn(async (doc) => doc) }));
jest.mock('../../../shared/adminAudit', () => ({ recordAdminAction: jest.fn() }));
jest.mock('../../../modules/notifications/notificationService', () => ({ channelAdded: jest.fn().mockResolvedValue(null) }));
jest.mock('../../../modules/conversations/conversationKeys.service', () => ({
    generateConversationKeyServerSide: jest.fn().mockResolvedValue(true),
    hasConversationKeys: jest.fn().mockResolvedValue(false),
}));

const Channel = require('../channel.model.js');
const Message = require('../../../modules/messages/message.model.js');
const identity = require('../../../identity');
const { saveWithRetry } = require('../../../../utils/mongooseRetry');
const ctrl = require('../channel.controller');

function makeRes() {
    const res = { statusCode: 200, body: null };
    res.status = (c) => { res.statusCode = c; return res; };
    res.json = (b) => { res.body = b; return res; };
    return res;
}

/** A findById result that works awaited directly or through .select().lean(). */
function found(doc) {
    const q = {
        select: () => q,
        lean: () => Promise.resolve(doc),
        then: (ok, ko) => Promise.resolve(doc).then(ok, ko),
    };
    return q;
}

function channelDoc(over = {}) {
    const ch = {
        _id: CH, workspace: WS, name: 'launch', description: '', isPrivate: true, isDefault: false, isPublic: false,
        createdBy: ANA, createdAt: new Date(0),
        members: [{ user: ANA }, { user: BEN }],
        admins: [ANA, BEN],
        tabs: [],
        ...over,
    };
    ch.isAdmin = (u) => ch.admins.some((a) => String(a) === String(u));
    ch.deleteOne = jest.fn();
    return ch;
}

const call = async (fn, { user = ANA, params = { id: CH }, body = {}, query = {} } = {}) => {
    const res = makeRes();
    await fn({ user: { sub: user }, params, body, query, app: { get: () => null } }, res);
    return res;
};

beforeEach(() => {
    jest.clearAllMocks();
    identity.workspaces.findById.mockResolvedValue({
        _id: WS, company: null,
        members: [
            { user: ANA, role: 'member', status: 'active' },
            { user: BEN, role: 'member', status: 'suspended' },
            { user: CAT, role: 'member' },
        ],
    });
});

describe('channel members list', () => {
    test('a stranger to the workspace cannot read a public channel\'s members', async () => {
        Channel.findById.mockReturnValue(found(channelDoc({ isPrivate: false })));
        const res = await call(ctrl.getChannelMembers, { user: OUT });
        expect(res.statusCode).toBe(404);
    });

    test('a workspace member outside a private channel cannot read its members', async () => {
        Channel.findById.mockReturnValue(found(channelDoc()));
        const res = await call(ctrl.getChannelMembers, { user: CAT });
        expect(res.statusCode).toBe(404);
    });

    test('a channel member gets the page they asked for', async () => {
        Channel.findById.mockReturnValue(found(channelDoc()));
        const res = await call(ctrl.getChannelMembers, { query: { limit: '1', offset: '1' } });
        expect(res.statusCode).toBe(200);
        expect(res.body).toMatchObject({ total: 2, hasMore: false });
        expect(res.body.members).toEqual([expect.objectContaining({ _id: BEN, isAdmin: true })]);
    });
});

describe('suspended channel admins', () => {
    test('cannot delete the channel', async () => {
        const ch = channelDoc();
        Channel.findById.mockResolvedValue(ch);
        const res = await call(ctrl.deleteChannel, { user: BEN });
        expect(res.statusCode).toBe(403);
        expect(ch.deleteOne).not.toHaveBeenCalled();
        expect(Message.deleteMany).not.toHaveBeenCalled();
    });

    test('cannot clear its messages', async () => {
        Channel.findById.mockResolvedValue(channelDoc());
        const res = await call(ctrl.clearChannelMessages, { user: BEN });
        expect(res.statusCode).toBe(403);
        expect(Message.deleteMany).not.toHaveBeenCalled();
    });

    test('an active admin still can', async () => {
        const ch = channelDoc();
        Channel.findById.mockResolvedValue(ch);
        const res = await call(ctrl.deleteChannel, { user: ANA });
        expect(res.statusCode).toBe(200);
        expect(ch.deleteOne).toHaveBeenCalled();
    });
});

describe('creating a channel', () => {
    test('refuses an over-long name and a suspended member in the list', async () => {
        let res = await call(ctrl.createChannel, { body: { workspaceId: WS, name: 'x'.repeat(81) } });
        expect(res.statusCode).toBe(400);
        res = await call(ctrl.createChannel, { body: { workspaceId: WS, name: 'ok', memberIds: [BEN] } });
        expect(res.statusCode).toBe(403);
        expect(Channel.create).not.toHaveBeenCalled();
    });

    test('more than 500 initial members is refused', async () => {
    const memberIds = Array.from({ length: 501 }, (_, i) => `64b0000000000000000${String(i).padStart(5, '0')}`);
    const res = await call(ctrl.createChannel, { body: { workspaceId: WS, name: 'big', memberIds } });
    expect(res.statusCode).toBe(400);
    expect(Channel.create).not.toHaveBeenCalled();
  });

  test('the creator becomes the channel admin; a taken name is a 409', async () => {
        Channel.create.mockImplementationOnce(async (d) => ({ ...d, _id: CH }));
        let res = await call(ctrl.createChannel, { body: { workspaceId: WS, name: ' Launch ', memberIds: [CAT] } });
        expect(res.statusCode).toBe(201);
        expect(Channel.create.mock.calls[0][0]).toMatchObject({ name: 'Launch', admins: [ANA], isPrivate: false, isDiscoverable: true });

        Channel.create.mockRejectedValueOnce(Object.assign(new Error('dup'), { code: 11000 }));
        res = await call(ctrl.createChannel, { body: { workspaceId: WS, name: 'launch' } });
        expect(res.statusCode).toBe(409);
    });
});

describe('privacy and details', () => {
    test('privacy must be a boolean, and a private channel stops being discoverable or public', async () => {
        const ch = channelDoc({ isPrivate: false, isDiscoverable: true, isPublic: true });
        Channel.findById.mockResolvedValue(ch);
        let res = await call(ctrl.toggleChannelPrivacy, { body: { isPrivate: 'yes' } });
        expect(res.statusCode).toBe(400);
        res = await call(ctrl.toggleChannelPrivacy, { body: { isPrivate: true } });
        expect(res.statusCode).toBe(200);
        expect(ch).toMatchObject({ isPrivate: true, isDiscoverable: false, isPublic: false });
    });

    test('removing a member also takes away their admin rights', async () => {
        const ch = channelDoc({ isPrivate: false });
        Channel.findById.mockResolvedValue(ch);
        const res = await call(ctrl.removeChannelMember, { body: { userId: BEN } });
        expect(res.statusCode).toBe(200);
        expect(ch.members.map((m) => m.user)).toEqual([ANA]);
        expect(ch.admins).toEqual([ANA]);
    });

    test('a description that is not text is refused', async () => {
        Channel.findById.mockResolvedValue(channelDoc());
        const res = await call(ctrl.updateChannelInfo, { body: { description: { $gt: '' } } });
        expect(res.statusCode).toBe(400);
        expect(saveWithRetry).not.toHaveBeenCalled();
    });
});

describe('canvas tabs', () => {
    test('a tab with an unknown type or a huge body is refused', async () => {
        Channel.findById.mockResolvedValue(channelDoc());
        let res = await call(ctrl.addTab, { body: { name: 'Plan', type: 'script' } });
        expect(res.statusCode).toBe(400);
        res = await call(ctrl.addTab, { body: { name: 'Plan', content: 'x'.repeat(500001) } });
        expect(res.statusCode).toBe(400);
        res = await call(ctrl.addTab, { body: { name: 'Plan', coverColor: 'var(--accent)' } });
        expect(res.statusCode).toBe(201);
    });

    test('a suspended member cannot add a tab', async () => {
        Channel.findById.mockResolvedValue(channelDoc());
        const res = await call(ctrl.addTab, { user: BEN, body: { name: 'Plan' } });
        expect(res.statusCode).toBe(403);
    });
});

describe('the public (signed-out) channel page', () => {
  test('a private, archived or unknown channel all answer 404, never "this channel is private"', async () => {
    for (const doc of [channelDoc({ isPublic: false }), channelDoc({ isPublic: true, isArchived: true }), null]) {
      Channel.findById.mockReturnValue(found(doc));
      const res = await call(ctrl.getPublicChannelById);
      expect(res.statusCode).toBe(404);
    }
    expect((await call(ctrl.getPublicChannelById, { params: { id: 'nope' } })).statusCode).toBe(404);
    Channel.findById.mockReturnValue(found(channelDoc({ isPublic: true, isArchived: false })));
    expect((await call(ctrl.getPublicChannelById)).statusCode).toBe(200);
  });
});
