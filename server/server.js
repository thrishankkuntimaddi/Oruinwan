require("dotenv").config();

// Logger first: env validation below logs before anything else is loaded.
const logger = require("./utils/logger");

const requiredEnvVars = [
  'MONGO_URI',
  'DATABASE_URL',   // identity, tasks, logs, embeddings and the event outbox live in PostgreSQL
  'ACCESS_TOKEN_SECRET',
  'REFRESH_TOKEN_SECRET',
  'FRONTEND_URL',
  'GOOGLE_CLIENT_ID',
  'SERVER_KEK'  
];

logger.info('🔍 Validating environment variables...');
const missing = requiredEnvVars.filter(varName => !process.env[varName]);

if (missing.length > 0) {
  logger.error('❌ FATAL: Missing required environment variables:');
  missing.forEach(varName => logger.error(`   - ${varName}`));
  logger.error('\n💡 Check your .env file or deployment environment settings');
  logger.error('   Required variables:', requiredEnvVars.join(', '));
  process.exit(1);
}

logger.info('✅ All required environment variables present');


// The docker-compose defaults are for local development only. Refuse to run in production
// with them, so a server started with the sample passwords cannot go live unnoticed.
const DEV_SECRETS = ['oruinwan-dev', 'oruinwan-dev-secret'];
if (process.env.NODE_ENV === 'production') {
  const leaked = ['DATABASE_URL', 'S3_SECRET_KEY', 'S3_ACCESS_KEY', 'MONGO_URI', 'REDIS_URL']
    .filter(name => DEV_SECRETS.some(s => String(process.env[name] || '').includes(s))
      || (name === 'S3_ACCESS_KEY' && process.env[name] === 'oruinwan'));
  if (leaked.length) {
    logger.error(`❌ FATAL: ${leaked.join(', ')} still use a development password from docker-compose.yml. Set your own values in .env.`);
    process.exit(1);
  }
  // Every emailed link starts with FRONTEND_URL: a live server must never send localhost links.
  const linkProblem = require('./src/shared/utils/webAppUrl').webAppUrlProblem();
  if (linkProblem) {
    logger.error(`❌ FATAL: ${linkProblem}. Set FRONTEND_URL to the web app's public https:// address.`);
    process.exit(1);
  }
}

const serverKekHex = process.env.SERVER_KEK || '';
if (serverKekHex.length !== 64) {
  logger.error(`❌ FATAL: SERVER_KEK must be exactly 64 hex characters / 32 bytes for AES-256 (got ${serverKekHex.length})`);
  logger.error('   Generate a valid key with: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"');
  process.exit(1);
}
logger.info(`✅ SERVER_KEK validated (64 hex chars = 32 bytes, AES-256 ready)`);

// The versioned keys that seal each user's master key (services/kekManager.service.js).
// A wrong one used to pass boot and only fail later, when someone signed up with Google.
const activeKekVersion = process.env.CRYPTO_KEK_ACTIVE_VERSION || '1';
const badKeks = Object.keys(process.env)
  .filter(name => /^CRYPTO_KEK_V\d+$/.test(name) && process.env[name] && !/^[0-9a-f]{64}$/i.test(process.env[name]));
const activeKekMissing = !process.env[`CRYPTO_KEK_V${activeKekVersion}`]
  && !(activeKekVersion === '1' && process.env.SERVER_CRYPTO_KEK);
if (badKeks.length || activeKekMissing) {
  if (badKeks.length) logger.error(`❌ FATAL: ${badKeks.join(', ')} must be exactly 64 hex characters / 32 bytes`);
  if (activeKekMissing) logger.error(`❌ FATAL: CRYPTO_KEK_ACTIVE_VERSION is ${activeKekVersion} but CRYPTO_KEK_V${activeKekVersion} is not set`);
  logger.error('   Generate a valid key with: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"');
  process.exit(1);
}
logger.info(`✅ CRYPTO_KEK_V${activeKekVersion} validated (active key-encryption key)`);
logger.info(`📦 Environment: ${process.env.NODE_ENV || 'development'}`);

const express = require("express");
const path = require("path");
const mongoose = require("mongoose");
const cors = require("cors");
const cookieParser = require("cookie-parser");
const http = require("http");
const { Server } = require("socket.io");

// One codebase, several process shapes (all | api | realtime | worker); see src/shared/processRole.js
const processRole = require('./src/shared/processRole');
const { getRedis, createSubscriber, closeRedis, isRedisConfigured } = require('./src/shared/redis');
const { scheduleJob, stopAllJobs } = require('./src/shared/jobs/scheduler');
const { connectDatabase } = require('./src/shared/db');
const { connectPostgres, closePostgres } = require('./src/shared/postgres');
const { applyRetentionPolicies } = require('./src/shared/retentionIndexes');
const presenceService = require('./src/features/presence/presence.service');
let stopEventConsumers = async () => {};

logger.info(`🧩 Process role: ${processRole.role} (http=${processRole.serves.http} sockets=${processRole.serves.sockets} jobs=${processRole.serves.jobs})`);
for (const warning of processRole.roleWarnings()) logger.warn(`⚠️  ${warning}`);

const { generateAuditDigest } = require('./src/services/auditDigestService');

const registerSocketAuth = require('./src/socket/socketAuth');
const registerSocketConnection = require('./src/socket/socketConnection');

const { notFoundHandler, globalErrorHandler } = require('./src/shared/middleware/errorHandlers');

const app = express();

app.set("trust proxy", 1);

// Behind the TLS proxy every request says X-Forwarded-Proto: https. Health checks from the
// container runtime, and trying the server out on the same machine, stay on plain HTTP.
const PLAIN_HTTP_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);
if (process.env.NODE_ENV === 'production') {
  app.use((req, res, next) => {

    if (req.headers['x-forwarded-proto'] !== 'https' && req.path !== '/api/health' && !PLAIN_HTTP_HOSTS.has(req.hostname)) {
      logger.info('⚠️ HTTP request detected, redirecting to HTTPS');
      return res.redirect(301, `https://${req.headers.host}${req.url}`);
    }
    next();
  });
}

// Incoming integration webhooks are HMAC-signed over the exact request bytes,
// so the raw body is kept for /api/v2/integrations/webhook/* only.
const { captureRawBody } = require('./src/features/integrations/webhook.verify');
// Bodies are parsed into memory: 5 MB is ample for every request except documents that can
// carry embedded images or whole workspaces (notes, knowledge pages, whiteboards, design
// reviews, meeting notes, imports and backups) and company registration (its verification
// document travels inside the JSON), which keep 50 MB.
const LARGE_BODY = /^\/api\/(v2\/(notes|knowledge|design-reviews|meetings|collaboration|backup)|workspace-os|companies\/register)(\/|$)/;
const parsers = (limit) => [
    express.json({ limit, verify: captureRawBody }),
    express.urlencoded({ limit, extended: true, verify: captureRawBody }),
];
const [jsonSmall, formSmall] = parsers('5mb');
const [jsonLarge, formLarge] = parsers('50mb');
app.use((req, res, next) => (LARGE_BODY.test(req.path) ? jsonLarge : jsonSmall)(req, res, next));
app.use((req, res, next) => (LARGE_BODY.test(req.path) ? formLarge : formSmall)(req, res, next));
app.use(cookieParser());
app.use(require('./src/shared/middleware/securityHeaders').securityHeaders());

const isProduction = process.env.NODE_ENV === 'production';
// FRONTEND_URL, CORS_EXTRA_ORIGINS, and localhost dev servers outside production
// (src/shared/allowedOrigins.js, also used for where Google/GitHub sign-in may return to).
const allowedOrigins = require('./src/shared/allowedOrigins').allowedOrigins();

logger.info('🌐 CORS allowed origins:', allowedOrigins);

app.use(
  cors({
    origin: allowedOrigins,
    credentials: true,
    // A device id the server made for a sign-in without one (devices.service assignDeviceId).
    exposedHeaders: ['X-Device-Id'],
  })
);

const { sanitizeInput } = require('./src/shared/middleware/validate');
app.use(sanitizeInput);
logger.info('🛡️ Input sanitization enabled');

// Per-IP limits sized for a whole office behind one IP; guessing protection is per account
// (src/features/auth/authRateLimits.js).
const { authLimiter, credentialLimiter, refreshLimiter } = require('./src/features/auth/authRateLimits').createAuthLimiters();
app.use("/api/auth", authLimiter, credentialLimiter, refreshLimiter);
// A ceiling on the whole API, far above real use (per person, else per IP; production only).
app.use('/api', require('./src/shared/middleware/apiRateLimit').apiRateLimit());
// Every sign-in is recorded and counted under a device id, made here when the client sent none.
app.use("/api/auth", require('./src/features/devices/devices.service').assignDeviceId);

app.use('/api/health', require('./src/shared/routes/health.routes'));

if (!processRole.serves.http) {
  // worker: health checks only. storage: health + the upload/download routes only.
  const STORAGE_PATHS = /^\/(v2\/uploads|upload)(\/|$)/;
  app.use('/api', (req, res, next) => {
    if (processRole.serves.storage && STORAGE_PATHS.test(req.path)) return next();
    return res.status(503).json({ message: `Not served by this ${processRole.role} process`, role: processRole.role });
  });
}

// Public icons (Oruinwan AI, agent avatars) are shown by the phone and desktop apps, which run on
// another origin: let them load these images (everything else stays same-origin).
app.use('/icons', (req, res, next) => { res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin'); next(); });
// The sticker cut-out engine (dist/vendor/mediapipe, platform/media/cutout.js): the phone and
// desktop apps load it from their own origin, so it is readable cross-origin and cached long
// (each version has its own folder).
app.use('/vendor/mediapipe', (req, res, next) => {
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  next();
});
// Lets phones open invitation links in the Oruinwan app instead of the browser.
app.use(require('./src/shared/routes/wellKnown').wellKnownRouter());
// Phones get the phone app's interface (dist/m/, the same UI as the Android app).
app.use(require('./src/shared/routes/phoneWebUi').phoneWebUi({ distDir: path.join(__dirname, '../dist') }));
app.use(express.static(path.join(__dirname, "../dist")));

const requireAuth = require("./src/shared/middleware/auth");

const { requireOwner, requireAdmin, requireManager } = require("./src/shared/middleware/permissionMiddleware");

// Local-disk fallback for workspace files only (used when GCS is not configured).
// Verification documents and anything else under uploads/ are never served here.
const INLINE_UPLOAD_TYPES = /^(image\/(?!svg)|video\/|audio\/|application\/pdf)/;
app.use('/uploads/files', express.static(path.join(__dirname, 'uploads', 'files'), {
  index: false,
  dotfiles: 'deny',
  setHeaders: (res, filePath) => {
    const type = require('mime-types').lookup(filePath) || 'application/octet-stream';
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (!INLINE_UPLOAD_TYPES.test(type)) {
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Disposition', 'attachment');
    }
  },
}));

const httpServer = http.createServer(app);

const io = new Server(httpServer, {
  cors: {
    origin: allowedOrigins,
    methods: ["GET", "POST"],
    credentials: true,
  },
});

if (isRedisConfigured()) {
  (async () => {
    try {
      const { createAdapter } = require('@socket.io/redis-adapter');
      const pubClient = getRedis();
      const subClient = createSubscriber();
      if (!pubClient || !subClient) throw new Error('shared Redis client unavailable');

      io.adapter(createAdapter(pubClient, subClient));
      logger.success('✅ [REDIS] Socket.IO Redis adapter connected — horizontal scaling enabled');
      subClient.on('error', (err) => logger.error('❌ [REDIS] sub client error:', err.message));
    } catch (err) {
      logger.error('⚠️  [REDIS] Adapter init failed — falling back to in-memory adapter (single-instance only):', err.message);
    }
  })();
} else {
  logger.info('ℹ️  [REDIS] REDIS_URL not set — running with in-memory adapter (single-instance mode)');
}

if (!processRole.serves.sockets) {
  // api/worker nodes keep `io` for emitting through the adapter but never hold client sockets.
  io.use((socket, next) => next(new Error(`Realtime connections are not served by this ${processRole.role} process`)));
}

app.set("io", io);

const { setIO } = require('./src/socket/getIO');
setIO(io);

app.use((req, res, next) => {
  req.io = io;
  next();
});

const { requireFlag } = require("./src/shared/featureFlags");
app.use("/api/flags", require("./src/shared/featureFlags/routes"));

app.use("/api/auth", require("./src/features/auth/auth.routes"));
app.use("/api/admin", require("./src/shared/middleware/auth"), require("./src/features/admin/admin.routes"));

app.use("/api/company/onboarding", require("./src/features/onboarding/onboarding.routes"));

app.use("/api/company", require("./src/features/security/security.routes")); 

// Integration router serves /scim/users* (SCIM Location headers use /api/scim/users) and
// /company/scim/tokens, /company/integrations/sync* — all reachable from the /api mount.
// The former duplicate /api/company mount only produced /api/company/company/* aliases.
const integrationRouter = require("./src/features/integration/integration.routes");
app.use("/api", integrationRouter);

app.use("/api/admin-dashboard", requireAuth, requireAdmin, require("./src/features/admin/admin-dashboard.routes"));
app.use("/api/owner-dashboard", requireAuth, requireOwner, require("./src/features/admin/owner-dashboard.routes"));

app.use("/api/manager-dashboard", requireAuth, requireManager, require("./src/features/admin/manager-dashboard.routes"));
app.use("/api/manager",           requireAuth, requireManager, require("./src/features/admin/manager-dashboard.routes"));


app.use("/api/chat", requireAuth, require("./src/features/chatlist/chatlist.routes"));
app.use("/api/channels", require("./src/features/channels/channel.routes"));

app.use("/api/otp", require("./src/shared/routes/otp.routes"));

app.use("/api/companies", require("./src/features/company/company.routes"));
app.use("/api/companies", require("./src/features/company/settings.routes"));
app.use("/api/companies", require("./src/features/company/metrics.routes"));
// Self-serve sign-up of a new company is behind a flag (Enterprise is set up for customers);
// verify/setup of companies that already exist keep working.
app.post("/api/companies/register", requireFlag("companySignup"));
app.use("/api/companies", require("./src/features/company-registration/registration.routes"));
app.use("/api/companies", require("./src/features/employees/employee.routes"));
app.use("/api/companies", require("./src/features/domain-verification/domain.routes"));
app.use("/api/departments", require("./src/features/departments/departments.routes"));

app.use("/api/workspace-templates", require("./src/features/workspace-templates/workspace-templates.routes"));
app.use("/api/teams", require("./src/features/teams/teams.routes"));
app.use("/api/companies", require("./src/features/company-org/org-chart.routes"));

app.use("/api/company", require("./src/features/people/people.routes"));
app.use("/api/company", require("./src/features/company-updates/updates.routes"));

app.use("/api/company", require("./src/features/company-analytics/analytics.routes"));

app.use("/api/workspaces", require("./src/features/workspaces/workspaces.routes"));

app.use("/api/workspace-os", require("./src/features/workspace-os/workspace-os.routes"));

app.use("/api/permissions", require("./src/features/permissions/permissions.routes"));

app.use("/api/compliance-logs", require("./src/features/compliance/compliance.routes"));

app.use("/api/platform/support", require("./src/features/support/platform-support.routes"));
// Tool actions called back by the standalone AI service (bearer AI_SERVICE_TOKEN).
app.use('/api/internal/ai-actions', require('./src/features/ai/ai.internal.routes'));
app.use("/api/internal", require("./src/features/internal-messaging/messaging.routes"));

app.use("/api", require("./routes/v1-to-v2-proxy"));
app.use("/api/upload", require("./src/shared/upload/upload.routes")); 
app.use("/api/updates", require("./src/features/updates/updates.routes"));
// Plan, limits and usage (free / pro / enterprise): see docs/api/plans.md.
app.use("/api/plan", require("./src/shared/plans/plan.routes"));
// Pro paid online with Razorpay (checkout, webhook, seat sync): see docs/api/billing.md.
app.use("/api/billing", require("./src/features/billing/billing.routes"));
app.use("/api/dashboard", require("./src/features/dashboard/dashboard.routes"));
app.use("/api/users", require("./src/features/users/user.routes"));
app.use("/api/search", require("./src/features/search/search.routes"));
app.use("/api/support", require("./src/features/support/support.routes"));
app.use("/api/managers", require("./src/features/managers/managers.routes"));
app.use("/api/analytics", require("./src/features/analytics/analytics.routes"));
// AI panel history first: saving it must not count against the AI request limit.
app.use("/api/ai/chats", require("./src/features/ai/aiChats.routes"));
app.use("/api/ai", require("./src/features/ai/ai.routes"));
// Agents & tools: install AI agents (Claude, ChatGPT…) and chat with them.
app.use("/api/agents", require("./src/features/agents/agents.routes"));
app.use("/api/connections", require("./src/features/connections/connections.routes"));


app.use("/api/ai", requireAuth, require("./src/features/ai/assistant/ai-assistant.routes"));

app.use("/api/ai", requireAuth, require("./src/features/ai/knowledge/ai-knowledge.routes"));

app.use("/api/ai", requireAuth, require("./src/features/ai/insights/ai-insights.routes"));

app.use("/api/activity", require("./src/features/activity/activity.routes"));

app.use("/api/sprints", requireFlag("planning"), require("./src/features/sprints/sprints.routes"));
app.use("/api/milestones", requireFlag("planning"), require("./src/features/milestones/milestones.routes"));
app.use("/api/v2/roadmap", requireFlag("planning"), require("./src/features/roadmap/roadmap.routes"));
app.use("/api/task-templates", require("./src/features/task-templates/task-templates.routes"));

// Domains that have moved to src/modules/<name> mount themselves (see src/modules/index.js).
const serverModules = require("./src/modules");
serverModules.registerModules({ app, io, requireAuth });


app.use("/api/v2/encryption", require("./src/modules/encryption/encryption.routes"));



app.use("/api/v2/identity", require("./src/modules/identity/identity.routes"));

app.use("/api/v2/conversations", require("./src/modules/conversations/conversationKeys.routes"));

app.use("/api/v2/crypto", require("./src/features/crypto/identity.routes"));

app.use("/api/v2/devices", require("./src/features/devices/devices.routes"));

// security.routes is mounted once at /api/company (see above); the /api/v2/security duplicate was removed.


// Successful writes here mark the person's Drive backup as due (at most hourly).
app.use(["/api/v2/tasks", "/api/v2/notes", "/api/v2/knowledge", "/api/v2/meetings", "/api/scheduled-meetings"], require("./src/features/drive-backup/driveBackup.service").markDirtyOnWrite);
app.use("/api/v2/tasks", require("./src/features/tasks/tasks.routes"));

app.use("/api/v2/notes", require("./src/features/notes/notes.routes"));

// Google Drive backup (docs/api/backup.md).
app.use("/api/v2/backup", require("./src/features/drive-backup/driveBackup.routes"));

app.use("/api/v2/favorites", require("./src/features/favorites/favorites.routes"));
// Pinned (max 3) and archived chats in a person's chat list.
app.use("/api/v2/conversation-prefs", require("./src/features/conversation-prefs/conversationPrefs.routes"));
// Send later (encrypted on the sender's device) and the Sent list.
app.use("/api/v2/scheduled-messages", require("./src/features/scheduled-messages/scheduledMessages.routes"));

app.use('/api/public', require('./src/features/developer/publicApi.versioning')); // /v1/* + deprecated unversioned alias

// No blanket requireAuth here: every reminders route applies requireAuth itself, and a
// blanket middleware on "/api" would force auth on every later /api/* route.
app.use("/api", require("./src/features/reminders/reminders.routes"));

app.use("/api/v2/link-preview", require("./src/modules/linkPreview/linkPreview.routes"));

app.use("/api/v2/status", require("./src/features/status/status.routes"));

// admin.routes is mounted once at /api/admin (with requireAuth); the unauthenticated
// /api/v2/admin duplicate was removed (no client uses it).

app.use("/api/v2/audit", require("./src/features/audit/audit.routes"));

app.use("/api/v2/uploads", require("./src/modules/uploads/upload.routes"));
// A person's sticker library and GIPHY search (stickers.service.js).
app.use("/api/v2/stickers", require("./src/features/stickers/stickers.routes"));

app.use("/api/v2/files", require("./src/features/files/files.routes"));
// Private chats: end-to-end encrypted between devices; the server holds no key (docs/PRIVATE_CHATS.md).
app.use("/api/private", requireFlag("privateChats"), require("./src/features/private-chats/privateChat.routes"));
app.use("/api/v2/design-reviews", requireFlag("designReviews"), require("./src/features/design-review/designReview.routes"));
app.use("/api/v2/knowledge", require("./src/features/knowledge/knowledge.routes"));

app.use("/api/v2/meetings", require("./src/features/meetings/meetings.routes"));
app.use("/api/v2/collaboration", require("./src/features/collaboration/collaboration.routes"));

app.use("/api/v2/automations", requireAuth, require("./src/features/automations/automation.routes"));

app.use("/api/v2/integrations", require("./src/features/integrations/integrations.routes"));

app.use("/api/auth/sso", requireFlag("sso"), require("./src/features/security/sso.routes"));

app.use("/api/auth/2fa", require("./src/features/security/twoFactor.routes"));

app.use("/api/compliance", require("./src/features/security/gdpr.routes"));

app.use("/api/security", require("./src/features/security/backup.routes"));

app.use("/api/push", require("./routes/push.routes"));

app.use('/api/developer', require('./src/features/developer/apiKeys.routes'));

app.use('/api/developer', require('./src/features/developer/bots.routes'));

app.use('/api/developer', require('./src/features/developer/apps.routes'));

require('./src/features/developer/seedApps').seedApps();

app.use('/api/marketplace', require('./src/features/community/marketplace.routes'));

if (processRole.serves.sockets) {
  // Before anything adds listeners: a listener that throws must not exit the process.
  require('./src/socket/safeListeners').registerSafeListeners(io);
  require('./src/socket/eventRateLimit').registerEventRateLimit(io);
  registerSocketAuth(io);
  registerSocketConnection(io);
  presenceService.startPresenceHeartbeat();
}

app.use('/api/scheduled-meetings', requireAuth, require('./src/features/meetings/scheduled-meetings.routes'));

// Single-origin deploys: any other page URL (a refresh on /workspace/…) loads the web app,
// whose router takes it from there. API paths and missing files still 404.
const WEB_INDEX = path.join(__dirname, '../dist/index.html');
const NOT_WEB_PATHS = /^\/(api|uploads|socket\.io)(\/|$)/;
app.get(/.*/, (req, res, next) => {
  if (NOT_WEB_PATHS.test(req.path) || path.extname(req.path) || !req.accepts('html')) return next();
  res.sendFile(WEB_INDEX, (err) => { if (err) next(); });
});

app.use(notFoundHandler);
app.use(globalErrorHandler); 

const PORT = process.env.PORT || 8080;

connectDatabase()
  .then(async () => {
    logger.success("MongoDB Connected ✔");

    // PostgreSQL (relational side). Off until DATABASE_URL is set; applies db/migrations on boot.
    const pg = await connectPostgres();

    // Rows from before UMEK envelopes were sealed: drop password-derived UMEKs, seal the rest.
    if (pg) {
      await require('./src/features/crypto/umekEnvelope').sealStoredUmeks()
        .catch((err) => logger.error('[CRYPTO] Could not seal stored UMEKs:', err.message));
    }

    // Object storage: make sure the bucket exists (S3 driver only).
    await require('./src/modules/uploads/upload.service').ensureBucket();

    // TTL indexes for the ever-growing log collections (no-op unless *_RETENTION_DAYS is set).
    await applyRetentionPolicies();

    // Modules may start cross-instance state sharing (huddles) on every role.
    serverModules.startModules({ io, jobs: processRole.serves.jobs });

    if (processRole.serves.jobs) {
      // Each job runs on one instance per interval fleet-wide (Redis lock in src/shared/jobs/scheduler.js).
      require('./src/features/reminders/reminders.cron').startRemindersCron(io);
      require('./src/features/tasks/tasks.cron').startRecurringTasksCron();
      // Retries task comment ↔ chat thread copies that failed (tasks.threadSync.js).
      require('./src/features/tasks/tasks.threadSync').startTaskThreadSyncJob();
      require('./src/features/security/retention.cron').startRetentionCron();
      require('./src/features/automations/automation.cron').startAutomationCron(io);
      require('./src/features/drive-backup/driveBackup.cron').startDriveBackupCron();
      require('./src/features/billing/billing.cron').startBillingSeatSyncCron();
      // Stale "online" flags (connections that dropped without a disconnect, server restarts).
      scheduleJob({
        name: 'presence-sweep',
        intervalMs: 5 * 60 * 1000,
        initialDelayMs: 2 * 60 * 1000,
        run: () => require('./src/features/presence/presence.service').sweepStaleOnline(),
      });
      require('./src/features/scheduled-messages/scheduledMessages.cron').startScheduledMessagesCron(io);
      scheduleJob({
        name: 'audit-digest',
        intervalMs: 60 * 60 * 1000,
        initialDelayMs: 5000,
        run: generateAuditDigest,
      });
      logger.info('✅ [AUDIT][PHASE1] Digest scheduler active (runs every 60 minutes)');

      // Event bus: outbox -> Redis Stream relay, plus consumers (webhooks, ...). Jobs processes only.
      const events = require('./src/shared/events');
      events.startOutboxRelay();
      events.startEventConsumers().then((stop) => { stopEventConsumers = stop; })
        .catch((err) => logger.error('[EVENTS] consumers failed to start:', err.message));
    } else {
      logger.info(`ℹ️  [JOBS] Background jobs are not run by this ${processRole.role} process`);
    }

    // A busy port is a config problem, not a crash: say so plainly and exit
    // without the uncaught-exception dump.
    httpServer.on('error', (err) => {
      if (err.code === 'EADDRINUSE') {
        logger.error(`Port ${PORT} is already in use. Stop the other process (lsof -i :${PORT}) or set PORT in server/.env.`);
        process.exit(1);
      }
      throw err;
    });


    httpServer.listen(PORT, () => {
      logger.success(`Server (Express + Socket.IO) running on port ${PORT} as "${processRole.role}"`);
      logger.info(`Environment: ${process.env.NODE_ENV || 'development'}`);
      logger.info(`CORS allowed origins: ${allowedOrigins.join(', ')}`);
      require('./utils/sendEmail').logEmailConfigWarnings();
    });

  })
  .catch((err) => {
    logger.error("MongoDB Connection Failed ❌", err);
    process.exit(1);
  });

async function shutdown(signal) {
  logger.info(`📴 [SHUTDOWN] ${signal} received — starting graceful shutdown`);

  
  const forceExit = setTimeout(() => {
    logger.error('❌ [SHUTDOWN] Drain timeout exceeded (30s) — forcing exit');
    process.exit(1);
  }, 30000);
  forceExit.unref(); 

  try {
    stopAllJobs();
    await stopEventConsumers();

    // Tell the other instances this process's users are gone before the sockets close.
    await presenceService.releaseAllPresence();

    logger.info('🔌 [SHUTDOWN] Closing Socket.IO...');
    await new Promise((resolve) => io.close(resolve));
    logger.info('✅ [SHUTDOWN] Socket.IO closed');

    
    logger.info('🌐 [SHUTDOWN] Draining HTTP connections...');
    // io.close() already closed the HTTP server it was attached to; a second close is not an error.
    await new Promise((resolve, reject) => httpServer.close((err) => (err && err.code !== 'ERR_SERVER_NOT_RUNNING') ? reject(err) : resolve()));
    logger.info('✅ [SHUTDOWN] HTTP server drained');

    
    logger.info('🗄️  [SHUTDOWN] Disconnecting MongoDB...');
    await mongoose.disconnect();
    logger.info('✅ [SHUTDOWN] MongoDB disconnected');
    await closeRedis();
    await closePostgres();

    clearTimeout(forceExit);
    logger.info('✅ [SHUTDOWN] Graceful shutdown complete');
    process.exit(0);
  } catch (err) {
    logger.error('❌ [SHUTDOWN] Error during shutdown:', err);
    process.exit(1);
  }
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

process.on('unhandledRejection', (reason, promise) => {
  logger.error('❌ [PROCESS] Unhandled Promise Rejection:', {
    reason: reason instanceof Error ? reason.message : reason,
    stack: reason instanceof Error ? reason.stack : undefined
  });
  
  if (isProduction) {
    process.exit(1);
  }
});

process.on('uncaughtException', (err) => {
  logger.error('❌ [PROCESS] Uncaught Exception - shutting down:', {
    error: err.message,
    stack: err.stack
  });
  
  process.exit(1);
});
