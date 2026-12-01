'use strict';

/**
 * Per-connection limit on client events. Each event costs a token from its bucket; a bucket
 * holds at most `burst` tokens and regains `rate` a second. Far above what a person or an
 * app's UI sends, but one connection can no longer push thousands of events a second at the
 * database and every room it is in. Events over the limit are dropped; the client hears
 * "rate-limited" at most once a second (and an ack it waits for gets an error).
 *
 * Call signalling (a join produces bursts of ICE candidates per peer) and live-editing
 * traffic (an update per keystroke, cursor moves) have their own, much larger bucket, so
 * they are bounded but never squeezed by chat traffic or each other's normal bursts.
 */

const LIMITS = {
  default: { burst: 60, rate: 20 },
  realtime: { burst: 600, rate: 200 },
};
const REALTIME = /^(huddle:(offer|answer|ice-candidate|renegotiate)|collab:(sync|awareness)|knowledge:cursor|file:cursor|design-review:pointer|meeting:notes_update|huddle:notes_op)$/;

const classOf = (event) => (typeof event === 'string' && REALTIME.test(event) ? 'realtime' : 'default');

function bucket(kind = 'default', now = Date.now()) {
  return { kind, tokens: LIMITS[kind].burst, at: now };
}

/** true when the event may run (and spends a token). */
function take(b, now = Date.now()) {
  const { burst, rate } = LIMITS[b.kind];
  b.tokens = Math.min(burst, b.tokens + ((now - b.at) / 1000) * rate);
  b.at = now;
  if (b.tokens < 1) return false;
  b.tokens -= 1;
  return true;
}

function registerEventRateLimit(io) {
  io.use((socket, next) => {
    const buckets = { default: bucket('default'), realtime: bucket('realtime') };
    let warnedAt = 0;
    socket.use((packet, nextPacket) => {
      const now = Date.now();
      const event = packet?.[0];
      if (take(buckets[classOf(event)], now)) return nextPacket();
      if (now - warnedAt > 1000) {
        warnedAt = now;
        socket.emit('rate-limited', { event });
      }
      const ack = packet?.[packet.length - 1];
      if (typeof ack === 'function') {
        try { ack({ error: 'Too many requests, slow down', code: 'RATE_LIMITED' }); } catch { /* already answered */ }
      }
      return undefined;
    });
    next();
  });
}

module.exports = { registerEventRateLimit, take, bucket, classOf, LIMITS };
