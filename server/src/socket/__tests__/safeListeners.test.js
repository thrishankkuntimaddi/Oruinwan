/**
 * A client event whose listener throws (sync or async) must not reach the process
 * handlers in server.js, which exit in production.
 */
const { EventEmitter } = require('events');
const { guardSocket } = require('../safeListeners');

jest.mock('../../../utils/logger', () => ({ error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn() }));

function fakeSocket() {
  const socket = new EventEmitter();
  socket.user = { id: 'u1' };
  return guardSocket(socket);
}

test('a listener that destructures a missing payload does not throw out of emit', () => {
  const socket = fakeSocket();
  socket.on('file:leave', ({ fileId }) => fileId);
  expect(() => socket.emit('file:leave')).not.toThrow();
  expect(() => socket.emit('file:leave', null)).not.toThrow();
});

test('an async listener that rejects is caught and the ack gets an error', async () => {
  const onRejection = jest.fn();
  process.on('unhandledRejection', onRejection);
  const socket = fakeSocket();
  socket.on('join-workspace', async ({ workspaceId }) => workspaceId);
  const ack = jest.fn();
  socket.emit('join-workspace', undefined, ack);
  await new Promise((r) => setImmediate(r));
  process.off('unhandledRejection', onRejection);
  expect(onRejection).not.toHaveBeenCalled();
  expect(ack).toHaveBeenCalledWith({ error: 'Internal server error', code: 'SERVER_ERROR' });
});

test('listeners still receive their arguments and can be removed', () => {
  const socket = fakeSocket();
  const seen = [];
  const fn = (a, b) => seen.push([a, b]);
  socket.on('x', fn);
  socket.emit('x', 1, 2);
  socket.off('x', fn);
  socket.emit('x', 3, 4);
  expect(seen).toEqual([[1, 2]]);
});

test('once listeners fire a single time', () => {
  const socket = fakeSocket();
  const fn = jest.fn();
  socket.once('y', fn);
  socket.emit('y');
  socket.emit('y');
  expect(fn).toHaveBeenCalledTimes(1);
});
