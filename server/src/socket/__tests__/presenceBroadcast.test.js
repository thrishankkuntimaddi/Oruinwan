'use strict';

/**
 * Presence changes go to the company room and the DM rooms the socket joined: no database
 * read per change, nothing to DMs of workspaces the person left, and "offline" still reaches
 * the rooms the socket was in before it disconnected.
 */

jest.mock('../../identity', () => ({ users: { findById: jest.fn(async () => ({ companyId: 'co1', roles: [] })) } }));
jest.mock('../../features/presence/presence.service', () => ({
    setOnline: jest.fn(async () => {}),
    setIdle: jest.fn(async () => {}),
    setOffline: jest.fn(async () => true),
}));
jest.mock('../../modules/notifications/viewingPresence', () => ({ registerViewingHandlers: jest.fn() }));
jest.mock('../chatHandlers', () => jest.fn((io, socket) => {
    // Stands in for room restoration: the DMs of workspaces the person still belongs to.
    socket.data.roomsReady = Promise.resolve().then(() => {
        socket.rooms.add('dm:d1');
        socket.rooms.add('dm:d2');
        socket.rooms.add('channel:c1');
    });
}));
jest.mock('../../../models/DMSession', () => ({ find: jest.fn() }));
let mockCompanySize = 50;
jest.mock('../../identity/queries/org', () => ({ users: { count: jest.fn(async () => mockCompanySize) } }));

const DMSession = require('../../../models/DMSession');
const registerSocketConnection = require('../socketConnection');

function setup() {
    const sent = [];
    let onConnection;
    const io = {
        on: (event, fn) => { if (event === 'connection') onConnection = fn; },
        to: (rooms) => ({ emit: (event, payload) => sent.push({ rooms: [].concat(rooms).sort(), event, payload }) }),
    };
    registerSocketConnection(io);
    const handlers = {};
    const socket = {
        id: 's1',
        user: { id: 'u1' },
        connected: true,
        data: {},
        rooms: new Set(['s1']),
        join(room) { this.rooms.add(room); },
        on(event, fn) { handlers[event] = fn; },
    };
    onConnection(socket);
    return { sent, socket, handlers };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

test('"online" waits for the rooms and reaches the company and every joined DM', async () => {
    const { sent } = setup();
    await flush();
    expect(sent).toEqual([{ rooms: ['company_co1', 'dm:d1', 'dm:d2'], event: 'user-status-changed', payload: { userId: 'u1', status: 'active' } }]);
    expect(DMSession.find).not.toHaveBeenCalled();
});

test('"away" and "offline" go to the same rooms, offline from the rooms held before disconnecting', async () => {
    const { sent, socket, handlers } = setup();
    await flush();
    sent.length = 0;
    handlers['user:idle']();
    await flush();
    expect(sent[0]).toMatchObject({ rooms: ['company_co1', 'dm:d1', 'dm:d2'], payload: { status: 'away' } });

    handlers.disconnecting();
    socket.rooms.clear();
    socket.connected = false;
    handlers.disconnect();
    await flush();
    expect(sent[1]).toMatchObject({ rooms: ['company_co1', 'dm:d1', 'dm:d2'], payload: { status: 'offline' } });
    expect(DMSession.find).not.toHaveBeenCalled();
});

test('a company above the limit hears status changes only through DMs', async () => {
  const registerSocketConnection = require('../socketConnection');
  registerSocketConnection._companySizes.clear();
  mockCompanySize = 5000;
  const { sent, handlers } = setup();
  await flush();
  // The first change goes out while the size is being counted (assumed small, as before).
  expect(sent[0].rooms).toContain('company_co1');
  sent.length = 0;
  handlers['user:idle']();
  await flush();
  expect(sent[0].rooms).toEqual(['dm:d1', 'dm:d2']);
  expect(sent[0].payload).toMatchObject({ status: 'away' });
  mockCompanySize = 50;
  registerSocketConnection._companySizes.clear();
});
