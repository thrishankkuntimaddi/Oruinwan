'use strict';

/**
 * Every client event listener runs guarded.
 *
 * socket.io calls listeners from process.nextTick, so a listener that throws (for
 * example `({ id }) => …` when a client emits the event with no payload, or null)
 * becomes an uncaughtException, and an async one that rejects becomes an
 * unhandledRejection: in production both exit the process (server.js), so one
 * malformed emit from any signed-in user would drop every connection. This wraps
 * each listener so such an error is logged and the client gets an ack error if it
 * asked for one.
 */

const logger = require('../../utils/logger');

const WRAPPED = Symbol('safeListener');

function report(event, socket, err, args) {
  logger.error({ event, userId: socket.user?.id, err: err?.message, stack: err?.stack }, 'Socket listener failed');
  const ack = args[args.length - 1];
  if (typeof ack === 'function') {
    try { ack({ error: 'Internal server error', code: 'SERVER_ERROR' }); } catch { /* ack already sent */ }
  }
}

function guard(socket, event, fn) {
  if (typeof fn !== 'function') return fn;
  if (!fn[WRAPPED]) {
    const safe = function safeListener(...args) {
      try {
        const out = fn.apply(this, args);
        if (out && typeof out.catch === 'function') out.catch((err) => report(event, socket, err, args));
        return out;
      } catch (err) {
        report(event, socket, err, args);
        return undefined;
      }
    };
    Object.defineProperty(fn, WRAPPED, { value: safe });
  }
  return fn[WRAPPED];
}

/** Patch one socket so every listener added from now on is guarded (and still removable). */
function guardSocket(socket) {
  for (const add of ['on', 'addListener', 'once', 'prependListener', 'prependOnceListener']) {
    const original = socket[add];
    if (typeof original !== 'function') continue;
    socket[add] = function guardedAdd(event, fn) {
      return original.call(this, event, guard(socket, event, fn));
    };
  }
  for (const remove of ['off', 'removeListener']) {
    const original = socket[remove];
    if (typeof original !== 'function') continue;
    socket[remove] = function guardedRemove(event, fn) {
      return original.call(this, event, (fn && fn[WRAPPED]) || fn);
    };
  }
  return socket;
}

/** io.use middleware: install before any connection handler registers listeners. */
function registerSafeListeners(io) {
  io.use((socket, next) => {
    guardSocket(socket);
    next();
  });
}

module.exports = { registerSafeListeners, guardSocket };
