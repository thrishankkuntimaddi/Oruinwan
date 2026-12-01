const logger = require('../../../utils/logger');
const mongoose = require("mongoose");
const readReceipts = require("../../modules/messages/readReceipts.service");

// The REST twin of the socket's `mark-chat-read` (used when the socket isn't connected):
// same access check, read times and events.
exports.resetUnread = async (req, res) => {
  try {
    const userId = req.user.sub;
    const { type, id, receipts } = req.body || {};

    if (!type || !id)
      return res.status(400).json({ message: "type and id required" });
    if (!mongoose.Types.ObjectId.isValid(String(id)))
      return res.status(400).json({ message: "Invalid conversation id" });

    let io = null;
    try { io = require("../../socket/getIO").getIO(); } catch { /* sockets optional */ }
    const result = await readReceipts.markConversationRead(io, { readerId: userId, type, id, receipts });
    if (!result.ok) {
      return result.reason === "forbidden"
        ? res.status(403).json({ message: "You are not in this conversation" })
        : res.status(400).json({ message: "type must be dm or channel" });
    }

    res.json({ success: true });
  } catch (err) {
    logger.error("RESET UNREAD ERROR:", err);
    res.status(500).json({ message: "Server error" });
  }
};
