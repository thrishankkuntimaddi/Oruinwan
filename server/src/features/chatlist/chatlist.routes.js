const express = require("express");
const router = express.Router();
const requireAuth = require("../../shared/middleware/auth");
const { resetUnread } = require("./chatlist.controller");

// The REST twin of the socket's mark-chat-read. The other old /api/chat routes (channel list,
// public channels, create/join, contacts) duplicated /api/channels and /api/people, were used by
// nothing, and the public-channel list returned every tenant's public channels with members.
router.post("/reset-unread", requireAuth, resetUnread);

module.exports = router;
