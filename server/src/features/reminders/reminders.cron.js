const MessageReminder = require('../../modules/messages/messageReminder.model');
require('../../modules/messages/message.model'); // registers the Message model so populate('messageId') works
const logger = require('../../../utils/logger');
const { scheduleJob } = require('../../shared/jobs/scheduler');
const { hydrate, USER_MIN } = require('../../identity/hydrate');

const INTERVAL_MS = 60 * 1000;

async function canStillRead(reminder) {
  if (!reminder.messageId || typeof reminder.messageId !== 'object') return false;
  const { checkMessageAccess } = require('../../modules/conversations/conversationAccess');
  const access = await checkMessageAccess(reminder.messageId, String(reminder.userId)).catch(() => ({ ok: false }));
  return access.ok;
}

const BATCH = 200;
const MAX_BATCHES = 10; // a backlog (say after downtime) drains over a few ticks, never in one huge query

const idOf = (v) => (v && typeof v === 'object' ? v._id || null : v || null);

/** One due reminder: claimed once (so two runs never both deliver it), then delivered. */
async function deliver(io, reminder, now) {
  const claimed = await MessageReminder.findOneAndUpdate(
    { _id: reminder._id, delivered: false },
    { $set: { delivered: true, deliveredAt: now } },
  );
  if (!claimed) return false;
  // Delivered only while they can still read the message (it may have been removed, or they
  // may have left the conversation or the workspace since setting it).
  if (!(await canStillRead(reminder))) return false;
  const msg = reminder.messageId;
  io.to(`user_${reminder.userId}`).emit('reminder-fired', {
    reminderId: reminder._id,
    message: msg,
    note: reminder.note,
    remindAt: reminder.remindAt
  });
  // Also a notification (Activity, the bell, a phone push), so someone offline when it came
  // due still gets it.
  let setByUsername = null;
  if (reminder.setBy && String(reminder.setBy) !== String(reminder.userId)) {
    const setter = await require('../../identity').users.findById(String(reminder.setBy)).catch(() => null);
    setByUsername = setter?.username || 'Someone';
  }
  await require('../../modules/notifications/notificationService').messageReminder(io, {
    recipientId: String(reminder.userId),
    workspaceId: idOf(msg.workspace) ? String(idOf(msg.workspace)) : null,
    channelId: idOf(msg.channel),
    dmSessionId: idOf(msg.dm),
    messageId: msg._id,
    note: reminder.note,
    setByUsername,
  }).catch((err) => logger.warn('[REMINDERS] notification failed:', err?.message));
  return true;
}

async function checkDueReminders(io, now = new Date()) {
  let fired = 0;
  for (let batch = 0; batch < MAX_BATCHES; batch++) {
    const due = await MessageReminder.find({ delivered: false, remindAt: { $lte: now } })
      .sort({ remindAt: 1 })
      .limit(BATCH)
      .populate('messageId')
      .lean();
    if (due.length === 0) break;
    // Senders live in PostgreSQL now; populate cannot reach them.
    await hydrate(due, { 'messageId.sender': USER_MIN });
    logger.debug(`[REMINDERS] Firing ${due.length} due reminder(s)`);
    for (const reminder of due) {
      if (await deliver(io, reminder, now).catch((err) => { logger.warn('[REMINDERS] delivery failed:', err?.message); return false; })) fired += 1;
    }
    if (due.length < BATCH) break;
  }
  return fired;
}

/**
 * Fires due message reminders. Runs on one instance per minute fleet-wide
 * (see shared/jobs/scheduler.js); the emit reaches every instance through
 * the Socket.IO Redis adapter.
 */
function startRemindersCron(io) {
  const stop = scheduleJob({
    name: 'reminders',
    intervalMs: INTERVAL_MS,
    run: async () => {
      await checkDueReminders(io);
      // Note reminders become notifications (Activity + phone push).
      await require('../notes/noteReminders').fireDue(io).catch((err) => logger.warn('[REMINDERS] note reminders failed:', err?.message));
    },
  });
  logger.info('✅ [REMINDERS] Cron started (60s interval)');
  return stop;
}

module.exports = { startRemindersCron, checkDueReminders };
