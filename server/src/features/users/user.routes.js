const express = require("express");
const router = express.Router();
const requireAuth = require("../../shared/middleware/auth");
const userController = require("./user.controller");
const checkLimit = require("../../shared/middleware/availabilityCheckLimit");

router.post("/check-username", checkLimit, userController.checkUsername);
router.post("/check-email", checkLimit, userController.checkEmail);
router.post("/check-phone", checkLimit, userController.checkPhone);

router.post("/block", requireAuth, userController.blockUser);
router.post("/unblock", requireAuth, userController.unblockUser);
router.get("/blocked", requireAuth, userController.getBlockedUsers);
router.post("/dm/:dmId/mute", requireAuth, userController.muteDM);
router.delete("/dm/:dmId/delete", requireAuth, userController.deleteDM);

router.patch("/status", requireAuth, userController.updateStatus);

// Profile card (mention popover / message headers): only for people you work with.
const userCardController = require("./userCard.controller");
router.get("/card", requireAuth, userCardController.getCardByUsername);
router.get("/:id/card", requireAuth, userCardController.getCardById);

router.delete("/me", requireAuth, userController.deleteAccount);

module.exports = router;
