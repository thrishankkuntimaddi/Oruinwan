'use strict';

jest.mock('axios', () => ({ post: jest.fn() }));
// Address check (DNS-resolving in real use): private, loopback and link-local are refused.
jest.mock('../../../modules/linkPreview/linkPreview.service', () => ({
  assertNotSSRF: jest.fn(async (url) => { if (/169\.254\.|\/\/10\.|\/\/192\.168\./.test(url)) throw new Error('private address'); }),
}));
jest.mock('../../../modules/notifications/notificationEventEmitter', () => ({ emit: jest.fn() }));

const axios = require('axios');
const crypto = require('crypto');
const Webhook = require('../webhook.model');
const trigger = require('../webhook.trigger');

describe('webhook.trigger', () => {
  test('matches both events[] and legacy event with $in', async () => {
    const find = jest.spyOn(Webhook, 'find').mockReturnValue({ lean: async () => [] });
    trigger.fire('64b000000000000000000001', 'message.sent', {});
    await new Promise(r => setImmediate(r));
    const q = find.mock.calls[0][0];
    expect(q.isActive).toBe(true);
    expect(q.$or).toEqual([
      { events: { $in: ['message.sent', '*'] } },
      { event: { $in: ['message.sent', '*'] } },
    ]);
  });

  test('sendTest signs the exact body and reports status', async () => {
    jest.spyOn(Webhook, 'findByIdAndUpdate').mockResolvedValue(null);
    axios.post.mockResolvedValue({ status: 204 });
    const hook = { _id: 'h1', workspaceId: 'w1', url: 'https://x.test', secret: 'k' };
    const out = await trigger.sendTest(hook);
    expect(out).toEqual({ status: 204, ok: true });
    const [url, body, opts] = axios.post.mock.calls[0];
    expect(url).toBe('https://x.test');
    const expected = 'sha256=' + crypto.createHmac('sha256', 'k').update(body).digest('hex');
    expect(opts.headers['X-Oruinwan-Signature']).toBe(expected);
    expect(JSON.parse(body).event).toBe('webhook.test');

    axios.post.mockRejectedValue(new Error('ECONNREFUSED'));
    expect(await trigger.sendTest(hook)).toEqual({ status: 0, ok: false });
  });

  test('eventsOf treats legacy event as [event]', () => {
    expect(Webhook.eventsOf({ event: 'task.created' })).toEqual(['task.created']);
    expect(Webhook.eventsOf({ events: ['a'], event: 'b' })).toEqual(['a']);
  });
});

describe('webhooks never reach the server\'s own network', () => {
  const trigger = require('../webhook.trigger');
  const Webhook = require('../webhook.model');

  test('a delivery to a cloud-metadata address is refused, not sent and not retried', async () => {
    axios.post.mockClear();
    jest.spyOn(Webhook, 'find').mockReturnValue({ lean: async () => [{ _id: 'h9', workspaceId: 'w1', url: 'https://169.254.169.254/latest', secret: 'k', events: ['task.created'], isActive: true }] });
    jest.spyOn(Webhook, 'findByIdAndUpdate').mockResolvedValue({});
    await trigger._dispatch('w1', 'task.created', { id: 't1' });
    expect(axios.post).not.toHaveBeenCalled();
    expect(Webhook.findByIdAndUpdate.mock.calls.length).toBeLessThanOrEqual(2);
  });

  test('a test delivery to a private address reports why, without a request', async () => {
    axios.post.mockClear();
    jest.spyOn(Webhook, 'findByIdAndUpdate').mockResolvedValue({});
    const out = await trigger.sendTest({ _id: 'h8', workspaceId: 'w1', url: 'https://10.0.0.5/hook', secret: 'k' });
    expect(out).toMatchObject({ ok: false, status: 0 });
    expect(out.error).toMatch(/not allowed/);
    expect(axios.post).not.toHaveBeenCalled();
  });
});
