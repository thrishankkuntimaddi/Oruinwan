const router = require('express').Router();
const { safeErrorMessage } = require('../../shared/utils/httpError');
const requireAuth = require('../../shared/middleware/auth');
const integrationService = require('./integration.service');
const aiProviderService = require('./ai-provider.service');
const { requireAIAccess } = require('../ai/ai.access');
const aiAdmin = requireAIAccess({ adminOnly: true });
const Webhook = require('./webhook.model');
const { requireFlag } = require('../../shared/featureFlags');

// Third-party provider connections are behind the "integrations" release flag,
// which is on by default (FEATURES_DISABLED=integrations turns it off).
// Outgoing webhooks and AI providers are always available.
const integrationsFlag = requireFlag('integrations');
const connectorService = require('./integration.connectors.service');

const mongoose = require('mongoose');
const requireWorkspaceMember = require('../../shared/middleware/requireWorkspaceMember');

const ADMIN_ROLES = ['owner', 'admin'];

// A malformed id would otherwise reach Mongo and surface as a 500.
function validWorkspaceId(req, res, next) {
  const id = req.query.workspaceId || req.body?.workspaceId;
  if (id && !mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({ message: 'Invalid workspaceId' });
  }
  next();
}

function requireWorkspaceAdmin(req, res, next) {
  if (!ADMIN_ROLES.includes(req.workspaceRole)) {
    return res.status(403).json({ message: 'Only workspace owners and admins can manage integrations and webhooks' });
  }
  next();
}

const member = [validWorkspaceId, requireWorkspaceMember];
const admin = [...member, requireWorkspaceAdmin];

// ── Incoming provider webhooks (no user session: authenticated per provider) ──
// GitHub: X-Hub-Signature-256 HMAC of the raw body; GitLab: X-Gitlab-Token;
// Jira and everything else: ?token=. The workspace must have a connected
// integration of that type. See webhook.verify.js.

const Integration = require('./integration.model');
const { verifyIncoming } = require('./webhook.verify');
const logger = require('../../../utils/logger');
const rateLimit = require('express-rate-limit');

const webhookLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: Number(process.env.INTEGRATIONS_WEBHOOK_PER_MIN || 600),
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `wh:${req.params.type}:${req.query.workspaceId || 'none'}`,
  validate: false,
  handler: (_req, res) => res.status(429).json({ message: 'Too many webhook deliveries' }),
});

function runAutomations(req, type, workspaceId, payload, automationEvent = null) {
  try {
    const automationService = require('../automations/automation.service');
    const io = req.app.get('io');
    const isMergedPR = type === 'github' && payload.action === 'closed' && payload.pull_request?.merged;
    if (isMergedPR) {
      automationService.processEvent('github.pr_merged', {
        workspaceId,
        repo: payload.repository?.name || '',
        title: payload.pull_request?.title || '',
        actor: payload.pull_request?.merged_by?.login || '',
        event: payload
      }, io);
    }
    automationService.processEvent('webhook.received', { workspaceId, webhookType: type, event: automationEvent || payload }, io);
  } catch (autoErr) {
    logger.error('[IntegrationWebhook] Automation processEvent failed:', autoErr.message);
  }
}

router.post('/webhook/:type', integrationsFlag, webhookLimiter, async (req, res) => {
  const { type } = req.params;
  const { workspaceId } = req.query;
  try {
    if (!workspaceId || !mongoose.Types.ObjectId.isValid(String(workspaceId))) {
      return res.status(401).json({ message: 'Unknown workspace' });
    }
    const isConnector = connectorService.isConnectorType(type);
    if (!isConnector && !['github', 'jira'].includes(type)) return res.status(404).json({ message: `No webhooks for ${type}` });
    const integration = await Integration.findOne({ workspaceId, type }).lean();
    if (!isConnector) {
      const check = verifyIncoming(type, req, integration);
      if (!check.ok) return res.status(check.status).json({ message: check.message });
    }

    let payload = req.body || {};
    // GitHub "application/x-www-form-urlencoded" deliveries wrap the JSON in `payload`.
    if (typeof payload.payload === 'string') {
      try { payload = JSON.parse(payload.payload); } catch { return res.status(400).json({ message: 'Invalid payload' }); }
    }

    const io = req.app.get('io');
    let result;
    let automationEvent = null;
    if (type === 'github') {
      const event = req.get('x-github-event') || '';
      result = await require('./github/github.events').processGithubEvent({ integration, event, payload, io });
    } else if (type === 'jira') {
      result = await require('./jira/jira.events').processJiraEvent({ integration, payload, io });
    } else {
      // Connectors check their own signatures (Slack, Teams, Linear, Bitbucket, …) first.
      if (type === 'slack' && payload?.type === 'url_verification') {
        await connectorService.processWebhook({ type, integration, req, payload: {}, io });
        return res.json({ challenge: payload.challenge });
      }
      const r = await connectorService.processWebhook({ type, integration, req, payload, io });
      result = r.body;
      automationEvent = r.automation;
    }

    Integration.updateOne({ _id: integration._id }, { lastEventAt: new Date() }).catch(() => {});
    runAutomations(req, type, workspaceId, payload, automationEvent);
    res.json(result);
  } catch (err) {
    if (err.statusCode && err.statusCode < 500) logger.warn({ err: err.message, type }, '[IntegrationWebhook] rejected');
    else logger.error({ err: err.message, type }, '[IntegrationWebhook] processing failed');
    res.status(err.statusCode || 500).json({ message: err.statusCode ? err.message : 'Webhook processing failed' });
  }
});

// ── Generic incoming webhooks (Slack-compatible {text}); the secret is in the URL ──

const incomingHooks = require('./incomingWebhook.service');
const hookLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: Number(process.env.INCOMING_HOOK_PER_MIN || 120),
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `hook:${req.params.id}`,
  validate: false,
  handler: (_req, res) => res.status(429).type('text/plain').send('rate_limited'),
});

router.post('/hooks/:id/:token', integrationsFlag, hookLimiter, async (req, res) => {
  try {
    let body = req.body || {};
    if (typeof body.payload === 'string') {
      try { body = JSON.parse(body.payload); } catch { return res.status(400).type('text/plain').send('invalid_payload'); }
    }
    await incomingHooks.deliver({ id: req.params.id, token: req.params.token, body, io: req.app.get('io') });
    res.type('text/plain').send('ok');
  } catch (err) {
    const status = err.statusCode || 500;
    if (status >= 500) logger.error({ err: err.message }, '[IncomingHook] delivery failed');
    res.status(status).type('text/plain').send(status >= 500 ? 'internal_error' : err.message);
  }
});

router.use(requireAuth);

router.get('/', integrationsFlag, ...member, async (req, res) => {
  try {
    const { workspaceId } = req.query;
    if (!workspaceId) return res.status(400).json({ message: 'workspaceId required' });

    const integrations = await integrationService.getIntegrations(workspaceId);
    res.json({ integrations });
  } catch (err) {
    res.status(err.statusCode || 500).json({ message: safeErrorMessage(err) });
  }
});

const devService = require('./integration.dev.service');
const { isDevType } = require('./integration.config');

router.post('/connect', integrationsFlag, ...admin, async (req, res) => {
  try {
    const { workspaceId, type, config, label } = req.body;
    if (!workspaceId || !type) return res.status(400).json({ message: 'workspaceId and type required' });

    // GitHub / Jira / Zoom: same as PUT /:type/config.
    if (isDevType(type)) {
      const result = await devService.saveConfig({ workspaceId, type, patch: config || {}, label, userId: req.user.sub, req });
      return res.status(201).json({ integration: result, ...result });
    }

    if (connectorService.isConnectorType(type)) {
      const result = await connectorService.saveConfig({ workspaceId, type, patch: config || {}, label, userId: req.user.sub, req });
      return res.status(201).json({ integration: result, ...result });
    }
    res.status(404).json({ message: `Unknown integration type: ${type}` });
  } catch (err) {
    res.status(err.statusCode || 500).json({ message: safeErrorMessage(err), ...(err.code && { code: err.code }) });
  }
});

router.post('/disconnect', integrationsFlag, ...admin, async (req, res) => {
  try {
    const { workspaceId, type } = req.body;
    if (!workspaceId || !type) return res.status(400).json({ message: 'workspaceId and type required' });

    const integration = await integrationService.disconnectIntegration({ workspaceId, type });
    res.json({ integration });
  } catch (err) {
    res.status(err.statusCode || 500).json({ message: safeErrorMessage(err) });
  }
});

// ── Developer integrations: GitHub, Jira, Zoom ───────────────────────────────

const { users: identityUsers } = require('../../identity');
const ghService = require('./github/github.service');
const { requireAIAccess: aiAccess } = require('../ai/ai.access');

const isAdminReq = (req) => ADMIN_ROLES.includes(req.workspaceRole);

function sendError(res, err) {
  const status = err.statusCode || err.status || 500;
  if (status >= 500 && !err.code) logger.error({ err: err.message }, '[integrations] request failed');
  res.status(status).json({ message: status >= 500 && !err.code ? 'Integration request failed' : err.message, ...(err.code && { code: err.code }) });
}

async function actorOf(req) {
  const u = await identityUsers.findById(req.user.sub).catch(() => null);
  return { id: req.user.sub, name: u?.username || null };
}

function devType(req, res, next) {
  if (!isDevType(req.params.type) && !connectorService.isConnectorType(req.params.type)) return res.status(404).json({ message: `Unknown integration type: ${req.params.type}` });
  next();
}

/** GitHub / Jira / Zoom have their own service; everything else is a connector. */
const serviceFor = (type) => (isDevType(type) ? devService : connectorService);

// What can be connected and how (forms, setup steps, routes, bridges, actions).
router.get('/catalog', integrationsFlag, ...member, (req, res) => {
  res.json({ connectors: connectorService.catalog() });
});

// Members get a redacted view; admins also see the Jira webhook URL (token masked).
router.get('/:type/config', integrationsFlag, devType, ...member, async (req, res) => {
  try {
    const view = await serviceFor(req.params.type).getConfig({ workspaceId: req.query.workspaceId, type: req.params.type, req, isAdmin: isAdminReq(req) });
    // Whether the caller connected their own account (GitHub, Jira): actions they start then work even without a workspace connection.
    if (['github', 'jira'].includes(req.params.type)) {
      view.connectedForYou = Boolean(await require('../connections/connections.service').personalFor(req.query.workspaceId, req.user.sub, req.params.type, { ws: req.workspace }));
    }
    res.json(view);
  } catch (err) { sendError(res, err); }
});

router.put('/:type/config', integrationsFlag, devType, ...admin, async (req, res) => {
  try {
    const { workspaceId, label, ...patch } = req.body || {};
    res.json(await serviceFor(req.params.type).saveConfig({ workspaceId, type: req.params.type, patch, label, userId: req.user.sub, req }));
  } catch (err) { sendError(res, err); }
});

router.post('/:type/rotate-secret', integrationsFlag, devType, ...admin, async (req, res) => {
  try {
    res.json(await serviceFor(req.params.type).rotateSecret({ workspaceId: req.body.workspaceId, type: req.params.type, req }));
  } catch (err) { sendError(res, err); }
});

router.post('/:type/test', integrationsFlag, devType, ...admin, async (req, res) => {
  try {
    const { workspaceId, ...patch } = req.body || {};
    res.json(await serviceFor(req.params.type).testConnection({ workspaceId, type: req.params.type, patch, userId: req.user.sub }));
  } catch (err) { sendError(res, err); }
});

router.get('/github/pr', integrationsFlag, ...member, async (req, res) => {
  try {
    const { workspaceId, repo, number } = req.query;
    res.json(await ghService.getPullView({ workspaceId, repo, number, userId: req.user.sub }));
  } catch (err) { sendError(res, err); }
});

router.get('/github/file', integrationsFlag, ...member, async (req, res) => {
  try {
    const { workspaceId, repo, ref, path } = req.query;
    const file = await ghService.getFileText({ workspaceId, repo, ref, path, userId: req.user.sub });
    res.set('Content-Type', 'text/plain; charset=utf-8');
    res.set('X-File-Language', file.language);
    res.set('X-File-Truncated', String(file.truncated));
    res.set('Cache-Control', 'private, max-age=60');
    res.send(file.text);
  } catch (err) { sendError(res, err); }
});

router.get('/github/prs', integrationsFlag, ...member, async (req, res) => {
  try {
    res.json(await ghService.listOpenPulls({ workspaceId: req.query.workspaceId, repo: req.query.repo || null, userId: req.user.sub }));
  } catch (err) { sendError(res, err); }
});

router.post('/github/issue', integrationsFlag, ...member, async (req, res) => {
  try {
    const { workspaceId, repo, title, body, taskId } = req.body || {};
    res.status(201).json(await ghService.createIssue({ workspaceId, repo, title, body, taskId, user: await actorOf(req), io: req.app.get('io') }));
  } catch (err) { sendError(res, err); }
});

// Members of the workspace, with AI enabled for it; rate-limited per workspace in github.review.
router.post('/github/pr/review', integrationsFlag, ...member, aiAccess(), async (req, res) => {
  try {
    const { workspaceId, repo, number, messageId } = req.body || {};
    if (messageId && !mongoose.Types.ObjectId.isValid(String(messageId))) return res.status(400).json({ message: 'Invalid messageId' });
    const r = await require('./github/github.review').runReview({ workspaceId, repo, number, messageId: messageId || null, userId: req.user.sub, io: req.app.get('io') });
    res.json({ review: r.review, summary: r.summary, risk: r.risk, filesReviewed: r.filesReviewed, skipped: r.skipped, messageId: r.messageId, replyId: r.replyId });
  } catch (err) { sendError(res, err); }
});

router.post('/jira/issue', integrationsFlag, ...member, async (req, res) => {
  try {
    const { workspaceId, projectKey, summary, description, issueType, taskId } = req.body || {};
    res.status(201).json(await devService.createJiraIssue({ workspaceId, projectKey, summary, description, issueType, taskId, user: await actorOf(req), io: req.app.get('io') }));
  } catch (err) { sendError(res, err); }
});

router.post('/zoom/meeting', integrationsFlag, ...member, async (req, res) => {
  try {
    const { workspaceId, topic, start, durationMinutes } = req.body || {};
    res.status(201).json(await devService.createZoomMeeting({ workspaceId, topic, start, durationMinutes }));
  } catch (err) { sendError(res, err); }
});

// ── Connector actions (list / search / create), attachments and imports ─────

function connectorType(req, res, next) {
  if (!connectorService.isConnectorType(req.params.type)) return res.status(404).json({ message: `Unknown integration type: ${req.params.type}` });
  next();
}

async function runConnectorAction(req, res, input) {
  try {
    res.json(await connectorService.runAction({
      workspaceId: input.workspaceId, type: req.params.type, action: req.params.action, input,
      user: await actorOf(req), isAdmin: isAdminReq(req), io: req.app.get('io'),
    }));
  } catch (err) { sendError(res, err); }
}

router.get('/:type/actions/:action', integrationsFlag, connectorType, ...member, (req, res) => runConnectorAction(req, res, { ...req.query }));
router.post('/:type/actions/:action', integrationsFlag, connectorType, ...member, (req, res) => runConnectorAction(req, res, { ...(req.body || {}) }));

router.post('/:type/attach', integrationsFlag, connectorType, ...member, async (req, res) => {
  try {
    const { workspaceId, itemId, taskId } = req.body || {};
    res.json(await connectorService.attachToTask({ workspaceId, type: req.params.type, itemId, taskId, user: await actorOf(req), io: req.app.get('io') }));
  } catch (err) { sendError(res, err); }
});

router.post('/:type/import', integrationsFlag, connectorType, ...member, async (req, res) => {
  try {
    const { workspaceId, id, parentId, categoryId } = req.body || {};
    res.status(201).json(await connectorService.importPage({ workspaceId, type: req.params.type, id, parentId, categoryId, user: await actorOf(req) }));
  } catch (err) { sendError(res, err); }
});

// ── Slack / Teams bridge ─────────────────────────────────────────────────────

router.get('/bridge/channels', integrationsFlag, ...member, async (req, res) => {
  try {
    res.json({ channels: await connectorService.bridgedChannels(req.query.workspaceId) });
  } catch (err) { sendError(res, err); }
});

// The sender's client relays the plaintext of a message it just sent (the server cannot decrypt it).
router.post('/bridge/relay', integrationsFlag, ...member, async (req, res) => {
  try {
    const { workspaceId, channelId, messageId, text } = req.body || {};
    res.json(await connectorService.relayMessage({ workspaceId, channelId, messageId, text, user: await actorOf(req) }));
  } catch (err) { sendError(res, err); }
});

// ── Generic incoming webhooks (management, admins) ──────────────────────────

router.get('/incoming-webhooks', integrationsFlag, ...admin, async (req, res) => {
  try {
    res.json({ webhooks: await incomingHooks.list(req.query.workspaceId, { req, isAdmin: true }) });
  } catch (err) { sendError(res, err); }
});

router.post('/incoming-webhooks', integrationsFlag, ...admin, async (req, res) => {
  try {
    const { workspaceId, channelId, name } = req.body || {};
    res.status(201).json({ webhook: await incomingHooks.create({ workspaceId, channelId, name, userId: req.user.sub, req }) });
  } catch (err) { sendError(res, err); }
});

router.patch('/incoming-webhooks/:hookId', integrationsFlag, ...admin, async (req, res) => {
  try {
    const { workspaceId, ...patch } = req.body || {};
    res.json({ webhook: await incomingHooks.update({ id: req.params.hookId, workspaceId, patch, req }) });
  } catch (err) { sendError(res, err); }
});

router.post('/incoming-webhooks/:hookId/rotate', integrationsFlag, ...admin, async (req, res) => {
  try {
    res.json({ webhook: await incomingHooks.rotate({ id: req.params.hookId, workspaceId: req.body?.workspaceId, req }) });
  } catch (err) { sendError(res, err); }
});

router.delete('/incoming-webhooks/:hookId', integrationsFlag, ...admin, async (req, res) => {
  try {
    await incomingHooks.remove({ id: req.params.hookId, workspaceId: req.query.workspaceId || req.body?.workspaceId });
    res.json({ message: 'Incoming webhook deleted' });
  } catch (err) { sendError(res, err); }
});

// ── Outgoing webhooks ────────────────────────────────────────────────────────
// Members may list; create/toggle/test/delete are for workspace owners/admins.
// The signing secret is returned once, on create.

const { assertWorkspaceMember, isValidId, sendAccessError, userIdOf } = require('../../shared/utils/workspaceAccess');
const webhookTrigger = require('./webhook.trigger');

const wsGate = (adminOnly) => (req, res, next) => {
  const workspaceId = req.query.workspaceId || req.body?.workspaceId;
  assertWorkspaceMember(workspaceId, userIdOf(req.user), { adminOnly })
    .then((access) => { req.webhookAccess = access; next(); })
    .catch(err => sendAccessError(res, err, next));
};
const wsMember = wsGate(false);
const wsAdmin = wsGate(true);

function publicWebhook(hook) {
  const { secret: _secret, event: _event, ...rest } = hook;
  return { ...rest, events: Webhook.eventsOf(hook) };
}

/** What a plain member sees: no secret, and the URL reduced to its origin (paths/queries often carry tokens). */
function memberWebhook(hook) {
  const { url, createdBy: _createdBy, lastStatusCode: _s, failureCount: _f, ...rest } = publicWebhook(hook);
  let origin = null;
  try { origin = new URL(url).origin; } catch { /* ignore */ }
  return { ...rest, url: origin };
}

const LOCAL_WEBHOOK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/** Validate a webhook URL: https, or plain http only for localhost / 127.0.0.1 (local testing). */
function parseWebhookUrl(url) {
  if (typeof url !== 'string' || !url.trim() || url.length > 2048) return null;
  let parsed;
  try { parsed = new URL(url.trim()); } catch { return null; }
  if (parsed.protocol === 'https:') return parsed;
  // Plain http to this machine is for local development only, never in production.
  if (parsed.protocol === 'http:' && LOCAL_WEBHOOK_HOSTS.has(parsed.hostname) && process.env.NODE_ENV !== 'production') return parsed;
  return null;
}

/** Load a webhook by :id for an admin of its workspace. Non-members get 404 (no id probing), members 403. */
async function loadManagedWebhook(req, { hideFromMembers = false } = {}) {
  const { HttpError } = require('../../shared/utils/workspaceAccess');
  if (!isValidId(req.params.id)) throw new HttpError(400, 'Invalid webhook id');
  const hook = await Webhook.findById(req.params.id).lean();
  if (!hook) throw new HttpError(404, 'Webhook not found');
  try {
    await assertWorkspaceMember(hook.workspaceId, userIdOf(req.user), { adminOnly: true });
  } catch (err) {
    if (err.status === 403 && err.code === 'WORKSPACE_ACCESS_DENIED') throw new HttpError(404, 'Webhook not found');
    if (err.status === 404) throw new HttpError(404, 'Webhook not found');
    if (hideFromMembers && err.status === 403) throw new HttpError(404, 'Webhook not found');
    throw err;
  }
  return hook;
}

router.get('/webhooks/events', (req, res) => {
  res.json({ events: Webhook.SUPPORTED_WEBHOOK_EVENTS, wildcard: '*' });
});

// Members may list (secret never included; non-admins see only the URL origin).
router.get('/webhooks', wsMember, async (req, res) => {
  try {
    const webhooks = await Webhook.find({ workspaceId: req.query.workspaceId })
      .select('-secret')
      .sort({ createdAt: -1 })
      .lean();
    const shape = req.webhookAccess?.isAdmin ? publicWebhook : memberWebhook;
    res.json({ webhooks: webhooks.map(shape) });
  } catch (err) {
    sendAccessError(res, err);
  }
});

router.post('/webhooks', wsAdmin, async (req, res) => {
  try {
    const { workspaceId, url } = req.body || {};
    let events = req.body?.events;
    if (events === undefined && req.body?.event !== undefined) events = [req.body.event];
    if (!Array.isArray(events) || events.length === 0) {
      return res.status(400).json({ message: 'events must be a non-empty array of event names' });
    }
    if (events.length > 50 || events.some(e => typeof e !== 'string')) {
      return res.status(400).json({ message: 'events must be an array of strings' });
    }
    const allowed = [...Webhook.SUPPORTED_EVENT_NAMES, '*'];
    const unknown = events.filter(e => !allowed.includes(e));
    if (unknown.length) {
      return res.status(400).json({ message: `Unsupported event(s): ${unknown.join(', ')}. Supported: ${allowed.join(', ')}` });
    }
    if (!url) return res.status(400).json({ message: 'url is required' });
    const parsed = parseWebhookUrl(url);
    if (!parsed) return res.status(400).json({ message: 'Webhook URL must be a valid https URL (plain http is allowed only for localhost)' });

    const webhook = await Webhook.create({
      workspaceId,
      events: [...new Set(events)],
      url: parsed.toString(),
      createdBy: req.user.sub
    });
    const obj = webhook.toObject();
    // The signing secret is shown once, here.
    res.status(201).json({ webhook: { ...publicWebhook(obj), secret: webhook.secret } });
  } catch (err) {
    if (err?.name === 'ValidationError') return res.status(400).json({ message: err.message });
    sendAccessError(res, err);
  }
});

router.patch('/webhooks/:id', async (req, res) => {
  try {
    const hook = await loadManagedWebhook(req);
    const active = req.body?.active ?? req.body?.isActive;
    if (typeof active !== 'boolean') return res.status(400).json({ message: 'active must be a boolean' });
    const update = { isActive: active };
    if (active) update.failureCount = 0;
    const updated = await Webhook.findByIdAndUpdate(hook._id, update, { new: true }).select('-secret').lean();
    res.json({ webhook: publicWebhook(updated) });
  } catch (err) {
    sendAccessError(res, err);
  }
});

router.post('/webhooks/:id/test', async (req, res) => {
  try {
    const hook = await loadManagedWebhook(req);
    const result = await webhookTrigger.sendTest(hook, { triggeredBy: req.user.sub });
    res.json(result);
  } catch (err) {
    sendAccessError(res, err);
  }
});

// Delete: anyone but an owner/admin of the webhook's workspace gets 404.
router.delete('/webhooks/:id', async (req, res) => {
  try {
    const hook = await loadManagedWebhook(req, { hideFromMembers: true });
    await Webhook.deleteOne({ _id: hook._id });
    res.json({ message: 'Webhook deleted' });
  } catch (err) {
    sendAccessError(res, err);
  }
});

router.get('/ai-providers', requireAIAccess(), async (req, res) => {
  try {
    const { workspaceId } = req.query;
    if (!workspaceId) return res.status(400).json({ message: 'workspaceId required' });

    const providers = await aiProviderService.getProviders(workspaceId);
    res.json({ providers });
  } catch (err) {
    res.status(500).json({ message: safeErrorMessage(err, 500) });
  }
});

router.post('/ai-providers/connect', aiAdmin, async (req, res) => {
  try {
    const { workspaceId, provider, config } = req.body;
    let { apiKey } = req.body;
    // A self-hosted engine (local_llm) usually has no key.
    if (!workspaceId || !provider || (!apiKey && provider !== 'local_llm')) {
      return res.status(400).json({ message: 'workspaceId, provider, and apiKey required' });
    }
    const PROVIDERS = ['openai', 'anthropic', 'gemini', 'xai', 'local_llm'];
    if (!PROVIDERS.includes(provider)) {
      return res.status(400).json({ message: `provider must be one of: ${PROVIDERS.join(', ')}` });
    }
    // Optional model id (e.g. claude-opus-5-5, gpt-5, grok-4); otherwise the provider's default.
    if (config?.model !== undefined && config.model !== null && (typeof config.model !== 'string' || config.model.length > 80)) {
      return res.status(400).json({ message: 'config.model must be a model id' });
    }
    if (typeof apiKey === 'string' && apiKey.length > 500) return res.status(400).json({ message: 'That API key is too long' });
    if (provider === 'local_llm') {
      if (!apiKey) apiKey = '';
      const baseUrl = config?.baseUrl;
      if (baseUrl !== undefined && baseUrl !== null && baseUrl !== '') {
        let u = null;
        try { u = new URL(String(baseUrl)); } catch { /* invalid */ }
        if (!u || !['http:', 'https:'].includes(u.protocol)) {
          return res.status(400).json({ message: 'config.baseUrl must be an http(s) URL' });
        }
      }
    }

    const record = await aiProviderService.connectProvider({
      workspaceId, provider, apiKey, config: config || {}, userId: req.user.sub
    });
    res.status(201).json({ provider: { ...record.toObject(), apiKey: '••••••••' } });
  } catch (err) {
    res.status(err.statusCode || 500).json({ message: safeErrorMessage(err) });
  }
});

router.post('/ai-providers/switch', aiAdmin, async (req, res) => {
  try {
    const { workspaceId, provider } = req.body;
    if (!workspaceId || !provider) return res.status(400).json({ message: 'workspaceId and provider required' });

    const updated = await aiProviderService.switchProvider({ workspaceId, provider });
    res.json({ provider: { ...updated.toObject(), apiKey: '••••••••' } });
  } catch (err) {
    res.status(err.statusCode || 500).json({ message: safeErrorMessage(err) });
  }
});

router.post('/ai-providers/disconnect', aiAdmin, async (req, res) => {
  try {
    const { workspaceId, provider } = req.body;
    if (!workspaceId || !provider) return res.status(400).json({ message: 'workspaceId and provider required' });

    const updated = await aiProviderService.disconnectProvider({ workspaceId, provider });
    res.json({ provider: updated });
  } catch (err) {
    res.status(500).json({ message: safeErrorMessage(err, 500) });
  }
});

module.exports = router;
