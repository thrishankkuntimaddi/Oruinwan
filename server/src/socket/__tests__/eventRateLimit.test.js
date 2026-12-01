'use strict';

const { registerEventRateLimit, classOf } = require('../eventRateLimit');

function connect() {
  let middleware;
  registerEventRateLimit({ use: (fn) => { middleware = fn; } });
  const emitted = [];
  let packetMw;
  const socket = { use: (fn) => { packetMw = fn; }, emit: (event, payload) => emitted.push({ event, payload }) };
  middleware(socket, () => {});
  const send = (event, ack) => {
    let ran = false;
    packetMw(ack ? [event, {}, ack] : [event, {}], () => { ran = true; });
    return ran;
  };
  return { send, emitted };
}

test('a flood of chat events is cut off after the burst; the client is told once', () => {
  const { send, emitted } = connect();
  const ran = Array.from({ length: 200 }, () => send('typing')).filter(Boolean).length;
  expect(ran).toBeGreaterThanOrEqual(60);
  expect(ran).toBeLessThan(70);
  expect(emitted.filter((e) => e.event === 'rate-limited')).toHaveLength(1);
});

test('a dropped event that waits for an ack is answered with an error', () => {
  const { send } = connect();
  for (let i = 0; i < 100; i++) send('add-reaction');
  const ack = jest.fn();
  expect(send('send-message', ack)).toBe(false);
  expect(ack).toHaveBeenCalledWith(expect.objectContaining({ code: 'RATE_LIMITED' }));
});

test('call signalling and live editing have their own large bucket', () => {
  const { send } = connect();
  for (let i = 0; i < 100; i++) send('typing'); // chat bucket used up
  const ice = Array.from({ length: 300 }, () => send('huddle:ice-candidate')).filter(Boolean).length;
  expect(ice).toBe(300);
  expect(classOf('collab:sync')).toBe('realtime');
  expect(classOf('huddle:notes_op')).toBe('realtime');
  expect(classOf('send-message')).toBe('default');
});
