const logger = require('../../../utils/logger');
const identity = require("../../identity");
const { hydrate } = require("../../identity/hydrate");
const Channel = require("../channels/channel.model.js");
const { recordAdminAction } = require("../../shared/adminAudit");
const { isValidId, userRoom } = require("../../shared/utils/workspaceAccess");

/**
 * Who may act on whom: nobody acts on the owner; only the owner acts on
 * admins; admins and the owner act on members. Returns an error message or null.
 */
function hierarchyError(actor, target, verb) {
    if (target.role === "owner") return `Cannot ${verb} the workspace owner`;
    if (target.role === "admin" && actor.role !== "owner") return `Only the workspace owner can ${verb} an admin`;
    return null;
}

function emitToUser(req, userId, event, payload) {
    const io = req.app?.get?.("io");
    if (io) io.to(userRoom(userId)).emit(event, payload);
}

function badIds(res, ...ids) {
    if (ids.some(id => !isValidId(id))) {
        res.status(400).json({ message: "Invalid id" });
        return true;
    }
    return false;
}

exports._internal = { hierarchyError };

exports.revokeInvite = async (req, res) => {
    try {
        const { workspaceId, inviteId } = req.params;
        const reason = req.body?.reason; 
        const userId = req.user?.sub;

        
        const workspace = await identity.workspaces.findById(workspaceId);
        if (!workspace) {
            return res.status(404).json({ message: "Workspace not found" });
        }

        
        const member = workspace.members.find(m => String(m.user) === String(userId));
        if (!member || (member.role !== "admin" && member.role !== "owner")) {
            return res.status(403).json({ message: "Only workspace admins can revoke invites" });
        }

        
        const { invites: inviteStore } = require("../../identity/queries/auth");
        const invite = await inviteStore.findById(inviteId);

        if (!invite) {
            return res.status(404).json({ message: "Invite not found" });
        }

        
        if (String(invite.workspace) !== String(workspaceId)) {
            return res.status(403).json({ message: "Invite does not belong to this workspace" });
        }

        
        if (invite.status === "accepted") {
            return res.status(400).json({ message: "Cannot revoke an already accepted invite" });
        }

        
        if (invite.status === "revoked") {
            return res.status(400).json({ message: "Invite is already revoked" });
        }

        
        Object.assign(invite, await inviteStore.update(invite._id, {
            status: "revoked", revokedBy: userId, revokedAt: new Date(), revokeReason: reason || "Revoked by admin",
        }));

        return res.json({
            message: "Invite revoked successfully",
            invite: {
                id: invite._id,
                email: invite.email,
                status: invite.status,
                revokedAt: invite.revokedAt
            }
        });
    } catch (err) {
        logger.error("REVOKE INVITE ERROR:", err);
        return res.status(500).json({ message: "Server error" });
    }
};

exports.getWorkspaceInvites = async (req, res) => {
    try {
        const { workspaceId } = req.params;
        const userId = req.user?.sub;

        
        const workspace = await identity.workspaces.findById(workspaceId);
        if (!workspace) {
            return res.status(404).json({ message: "Workspace not found" });
        }

        
        const member = workspace.members.find(m => String(m.user) === String(userId));
        if (!member || (member.role !== "admin" && member.role !== "owner")) {
            return res.status(403).json({ message: "Only workspace admins can view invites" });
        }

        const { invites: inviteStore } = require("../../identity/queries/auth");
        const invites = await inviteStore.listByWorkspace(workspaceId);
        await hydrate(invites, { invitedBy: { type: 'user', fields: ['username', 'email'] } });

        
        const pending = [];
        const accepted = [];
        const revoked = [];
        const expired = [];

        const now = new Date();

        
        for (const invite of invites) {
            const inviteData = {
                id: invite._id,
                email: invite.email,
                role: invite.role,
                invitedBy: invite.invitedBy?.username,
                createdAt: invite.createdAt,
                expiresAt: invite.expiresAt,
                status: invite.status,
                inviteType: invite.inviteType || 'link',  
                used: invite.used || false  
            };

            if (invite.status === "pending" && invite.expiresAt < now) {
                expired.push({ ...inviteData, status: "expired" });
            } else if (invite.status === "pending") {
                pending.push(inviteData);
            } else if (invite.status === "accepted") {
                accepted.push(inviteData);
            } else if (invite.status === "revoked") {
                revoked.push({
                    ...inviteData,
                    revokedBy: invite.revokedBy,
                    revokedAt: invite.revokedAt,
                    revokeReason: invite.revokeReason
                });
            }
        }

        
        
        const emailCounts = {};
        pending.forEach(invite => {
            if (invite.email) {  
                emailCounts[invite.email] = (emailCounts[invite.email] || 0) + 1;
            }
        });

        
        const duplicateEmails = Object.keys(emailCounts).filter(email => emailCounts[email] > 1);
        const pendingWithDuplicates = pending.map(invite => ({
            ...invite,
            isDuplicate: invite.email ? duplicateEmails.includes(invite.email) : false,  
            duplicateCount: invite.email ? (emailCounts[invite.email] || 1) : 1
        }));

        return res.json({
            pending: pendingWithDuplicates,
            accepted,
            revoked,
            expired,
            total: invites.length,
            duplicateEmails,
            duplicateCount: duplicateEmails.length
        });
    } catch (err) {
        logger.error("GET WORKSPACE INVITES ERROR:", err);
        return res.status(500).json({ message: "Server error" });
    }
};

exports.resendInvite = async (req, res) => {
    try {
        const { workspaceId, inviteId } = req.params;
        const userId = req.user?.sub;

        
        const workspace = await identity.workspaces.findById(workspaceId);
        if (!workspace) {
            return res.status(404).json({ message: "Workspace not found" });
        }

        
        const member = workspace.members.find(m => String(m.user) === String(userId));
        if (!member || (member.role !== "admin" && member.role !== "owner")) {
            return res.status(403).json({ message: "Only workspace admins can resend invites" });
        }

        
        const { invites: inviteStore } = require("../../identity/queries/auth");
        const invite = await inviteStore.findById(inviteId);

        if (!invite) {
            return res.status(404).json({ message: "Invite not found" });
        }

        
        if (String(invite.workspace) !== String(workspaceId)) {
            return res.status(403).json({ message: "Invite does not belong to this workspace" });
        }

        
        const now = new Date();
        const _isExpired = invite.expiresAt < now;

        if (invite.status === "accepted") {
            return res.status(400).json({ message: "Cannot resend an already accepted invite" });
        }

        if (invite.status === "revoked") {
            return res.status(400).json({ message: "Cannot resend a revoked invite" });
        }

        
        const crypto = require("crypto");
        const sha256 = (v) => crypto.createHash("sha256").update(v).digest("hex");
        const raw = crypto.randomBytes(32).toString("hex");
        const tokenHash = sha256(raw);
        const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); 

        
        Object.assign(invite, await inviteStore.update(invite._id, { tokenHash, expiresAt, status: "pending" }));

        const inviteLink = `${require('../../shared/utils/webAppUrl').webAppUrl()}/join-workspace?token=${raw}`;

        
        // Link-type invites carry no address; there is nothing to resend by email.
        if (!invite.email) {
            return res.status(400).json({
                message: "This invite was created as a shareable link and has no email address. Copy the link and share it instead.",
                emailSent: false,
                invite: { id: invite._id, expiresAt: invite.expiresAt, inviteLink }
            });
        }

        const sendEmail = require("../../../utils/sendEmail");
        let emailSent = false;
        let emailError = null;
        try {
            const { workspaceInviteReminderTemplate } = require('../../../utils/emailTemplates');
            const reminder = workspaceInviteReminderTemplate(invite.email.split('@')[0], workspace.name, inviteLink);
            await sendEmail({ to: invite.email, subject: reminder.subject, html: reminder.html, text: reminder.text });

            emailSent = true;
        } catch (emailErr) {
            logger.error({ err: emailErr.message, email: invite.email }, 'Invite reminder email could not be delivered');
            emailError = emailErr.message;
        }

        return res.status(emailSent ? 200 : 502).json({
            message: emailSent
                ? "Invite resent successfully"
                : "Invite renewed, but the email could not be delivered. Share the invite link manually or fix the email provider.",
            emailSent,
            emailError,
            invite: {
                id: invite._id,
                email: invite.email,
                expiresAt: invite.expiresAt,
                inviteLink
            }
        });
    } catch (err) {
        logger.error("RESEND INVITE ERROR:", err);
        return res.status(500).json({ message: "Server error" });
    }
};

exports.suspendMember = async (req, res) => {
    try {
        const { workspaceId, userId: targetUserId } = req.params;
        const adminId = req.user?.sub;
        if (badIds(res, workspaceId, targetUserId)) return;

        
        const workspace = await identity.workspaces.findById(workspaceId);
        if (!workspace) {
            return res.status(404).json({ message: "Workspace not found" });
        }

        
        const admin = workspace.members.find(m => String(m.user) === String(adminId) && (m.status || "active") === "active");
        if (!admin || (admin.role !== "admin" && admin.role !== "owner")) {
            return res.status(403).json({ message: "Only workspace admins can suspend members" });
        }

        
        if (String(targetUserId) === String(adminId)) {
            return res.status(400).json({ message: "You cannot suspend yourself" });
        }

        
        const targetMember = workspace.members.find(m => String(m.user) === String(targetUserId));
        if (!targetMember) {
            return res.status(404).json({ message: "User is not a member of this workspace" });
        }

        
        const suspendDenied = hierarchyError(admin, targetMember, "suspend");
        if (suspendDenied) {
            return res.status(403).json({ message: suspendDenied });
        }

        
        if (targetMember.status === "suspended") {
            return res.status(400).json({ message: "Member is already suspended" });
        }

        
        await identity.workspaces.updateMember(workspaceId, targetUserId, {
            status: "suspended", suspendedAt: new Date(), suspendedBy: adminId,
        });

        await recordAdminAction({
            userId: adminId, companyId: workspace.company, action: 'workspace.member_suspended', category: 'permissions', severity: 'warning',
            resourceType: 'Workspace', resourceId: workspace._id, resourceName: workspace.name,
            details: { targetUserId }, req,
        });

        emitToUser(req, targetUserId, "workspace:access-revoked", { workspaceId: String(workspaceId), reason: "suspended" });

        return res.json({
            message: "Member suspended successfully",
            userId: targetUserId
        });
    } catch (err) {
        logger.error("SUSPEND MEMBER ERROR:", err);
        return res.status(500).json({ message: "Server error" });
    }
};

exports.restoreMember = async (req, res) => {
    try {
        const { workspaceId, userId: targetUserId } = req.params;
        const adminId = req.user?.sub;
        if (badIds(res, workspaceId, targetUserId)) return;

        
        const workspace = await identity.workspaces.findById(workspaceId);
        if (!workspace) {
            return res.status(404).json({ message: "Workspace not found" });
        }

        
        const admin = workspace.members.find(m => String(m.user) === String(adminId) && (m.status || "active") === "active");
        if (!admin || (admin.role !== "admin" && admin.role !== "owner")) {
            return res.status(403).json({ message: "Only workspace admins can restore members" });
        }

        
        const targetMember = workspace.members.find(m => String(m.user) === String(targetUserId));
        if (!targetMember) {
            return res.status(404).json({ message: "User is not a member of this workspace" });
        }

        
        const restoreDenied = hierarchyError(admin, targetMember, "restore");
        if (restoreDenied) {
            return res.status(403).json({ message: restoreDenied });
        }

        if (targetMember.status !== "suspended") {
            return res.status(400).json({ message: "Member is not suspended" });
        }

        
        await identity.workspaces.updateMember(workspaceId, targetUserId, {
            status: "active", suspendedAt: null, suspendedBy: null,
        });

        await recordAdminAction({
            userId: adminId, companyId: workspace.company, action: 'workspace.member_restored', category: 'permissions', severity: 'info',
            resourceType: 'Workspace', resourceId: workspace._id, resourceName: workspace.name,
            details: { targetUserId }, req,
        });

        emitToUser(req, targetUserId, "workspace:access-restored", { workspaceId: String(workspaceId) });

        return res.json({
            message: "Member restored successfully",
            userId: targetUserId
        });
    } catch (err) {
        logger.error("RESTORE MEMBER ERROR:", err);
        return res.status(500).json({ message: "Server error" });
    }
};

exports.changeRole = async (req, res) => {
    try {
        const { workspaceId, userId: targetUserId } = req.params;
        const newRole = req.body?.newRole ?? req.body?.role;
        const adminId = req.user?.sub;
        if (badIds(res, workspaceId, targetUserId)) return;

        
        if (!['member', 'admin'].includes(newRole)) {
            return res.status(400).json({ message: "Invalid role. Must be 'member' or 'admin'" });
        }

        
        const workspace = await identity.workspaces.findById(workspaceId);
        if (!workspace) {
            return res.status(404).json({ message: "Workspace not found" });
        }

        
        const admin = workspace.members.find(m => String(m.user) === String(adminId) && (m.status || "active") === "active");
        if (!admin || (admin.role !== "admin" && admin.role !== "owner")) {
            return res.status(403).json({ message: "Only workspace admins can change member roles" });
        }

        
        if (String(targetUserId) === String(adminId)) {
            return res.status(400).json({ message: "You cannot change your own role" });
        }

        
        const targetMember = workspace.members.find(m => String(m.user) === String(targetUserId));
        if (!targetMember) {
            return res.status(404).json({ message: "User is not a member of this workspace" });
        }

        
        const roleDenied = hierarchyError(admin, targetMember, "change the role of");
        if (roleDenied) {
            return res.status(403).json({ message: roleDenied });
        }

        
        if (targetMember.role === newRole) {
            return res.status(400).json({ message: `Member is already ${newRole}` });
        }

        
        const previousRole = targetMember.role;
        // The membership row is the only copy of the role (users carry no workspaces list now).
        await identity.workspaces.updateMember(workspaceId, targetUserId, { role: newRole });
        emitToUser(req, targetUserId, "workspace:role-updated", {
            workspaceId: String(workspace._id), userId: String(targetUserId), role: newRole,
        });

        await recordAdminAction({
            userId: adminId, companyId: workspace.company, action: 'workspace.member_role_changed', category: 'permissions', severity: 'warning',
            resourceType: 'Workspace', resourceId: workspace._id, resourceName: workspace.name,
            details: { targetUserId, previousRole, newRole }, req,
        });

        return res.json({
            message: "Member role updated successfully",
            userId: targetUserId,
            newRole
        });
    } catch (err) {
        logger.error("CHANGE ROLE ERROR:", err);
        return res.status(500).json({ message: "Server error" });
    }
};

exports.removeMember = async (req, res) => {
    try {
        const { workspaceId } = req.params;
        const targetUserId = req.body?.userId;
        const adminId = req.user?.sub;

        if (!targetUserId) {
            return res.status(400).json({ message: "User ID is required" });
        }
        if (badIds(res, workspaceId, targetUserId)) return;

        
        const workspace = await identity.workspaces.findById(workspaceId);
        if (!workspace) {
            return res.status(404).json({ message: "Workspace not found" });
        }

        
        const admin = workspace.members.find(m => String(m.user) === String(adminId) && (m.status || "active") === "active");
        if (!admin || (admin.role !== "admin" && admin.role !== "owner")) {
            return res.status(403).json({ message: "Only workspace admins can remove members" });
        }

        
        if (String(targetUserId) === String(adminId)) {
            return res.status(400).json({ message: "You cannot remove yourself. Use leave workspace instead." });
        }

        
        const targetMember = workspace.members.find(m => String(m.user) === String(targetUserId));
        if (!targetMember) {
            return res.status(404).json({ message: "User is not a member of this workspace" });
        }

        const removeDenied = hierarchyError(admin, targetMember, "remove");
        if (removeDenied) {
            return res.status(403).json({ message: removeDenied });
        }

        
        await identity.workspaces.removeMember(workspaceId, targetUserId, { hard: true });

        
        await Channel.updateMany(
            { workspace: workspaceId },
            { $pull: { members: { user: targetUserId }, admins: targetUserId } }
        );

        
        const DMSession = require("../../../models/DMSession");
        await DMSession.updateMany(
            { workspace: workspaceId, participants: targetUserId },
            { $set: { status: "closed" } }
        );


        await recordAdminAction({
            userId: adminId, companyId: workspace.company, action: 'workspace.member_removed', category: 'permissions', severity: 'warning',
            resourceType: 'Workspace', resourceId: workspace._id, resourceName: workspace.name,
            details: { targetUserId }, req,
        });

        emitToUser(req, targetUserId, "workspace:access-revoked", { workspaceId: String(workspaceId), reason: "removed" });

        return res.json({
            message: "Member removed successfully",
            removedUserId: targetUserId
        });
    } catch (err) {
        logger.error("REMOVE MEMBER ERROR:", err);
        return res.status(500).json({ message: "Server error" });
    }
};

exports.bulkRevokeInvites = async (req, res) => {
    try {
        const { workspaceId } = req.params;
        const { inviteIds, reason } = req.body;
        const userId = req.user?.sub;

        
        if (!Array.isArray(inviteIds) || inviteIds.length === 0) {
            return res.status(400).json({ message: "inviteIds must be a non-empty array" });
        }
        if (inviteIds.length > 500) {
            return res.status(400).json({ message: "At most 500 invites at a time" });
        }

        
        const workspace = await identity.workspaces.findById(workspaceId);
        if (!workspace) {
            return res.status(404).json({ message: "Workspace not found" });
        }

        
        const member = workspace.members.find(m => String(m.user) === String(userId));
        if (!member || (member.role !== "admin" && member.role !== "owner")) {
            return res.status(403).json({ message: "Only workspace admins can revoke invites" });
        }

        const { invites: inviteStore } = require("../../identity/queries/auth");

        
        const invites = await inviteStore.findManyInWorkspace(workspaceId, inviteIds);

        if (invites.length === 0) {
            return res.status(404).json({ message: "No matching invites found" });
        }

        let revokedCount = 0;
        const errors = [];

        
        for (const invite of invites) {
            
            if (invite.status === "accepted") {
                errors.push({ id: invite._id, error: "Already accepted" });
                continue;
            }
            if (invite.status === "revoked") {
                errors.push({ id: invite._id, error: "Already revoked" });
                continue;
            }

            await inviteStore.update(invite._id, {
                status: "revoked", revokedBy: userId, revokedAt: new Date(), revokeReason: reason || "Bulk revoked by admin",
            });
            revokedCount++;
        }

        return res.json({
            message: `Successfully revoked ${revokedCount} invitation(s)`,
            revokedCount,
            totalRequested: inviteIds.length,
            errors: errors.length > 0 ? errors : undefined
        });
    } catch (err) {
        logger.error("BULK REVOKE INVITES ERROR:", err);
        return res.status(500).json({ message: "Server error" });
    }
};

exports.bulkDeleteInvites = async (req, res) => {
    try {
        const { workspaceId } = req.params;
        const { inviteIds } = req.body;
        const userId = req.user?.sub;

        
        if (!Array.isArray(inviteIds) || inviteIds.length === 0) {
            return res.status(400).json({ message: "inviteIds must be a non-empty array" });
        }
        if (inviteIds.length > 500) {
            return res.status(400).json({ message: "At most 500 invites at a time" });
        }

        
        const workspace = await identity.workspaces.findById(workspaceId);
        if (!workspace) {
            return res.status(404).json({ message: "Workspace not found" });
        }

        
        const member = workspace.members.find(m => String(m.user) === String(userId));
        if (!member || (member.role !== "admin" && member.role !== "owner")) {
            return res.status(403).json({ message: "Only workspace admins can delete invites" });
        }

        const { invites: inviteStore } = require("../../identity/queries/auth");

        // Only finished invites go: revoked, accepted, used, or pending past expiry.
        const result = await inviteStore.deleteFinished(workspaceId, inviteIds, new Date());

        
        if (result.deletedCount === 0) {
            logger.warn('⚠️ No invitations were deleted - they may be active pending invitations');
        }

        return res.json({
            message: result.deletedCount > 0
                ? `Successfully deleted ${result.deletedCount} invitation(s)`
                : 'No invitations were deleted (active pending invitations cannot be deleted)',
            deletedCount: result.deletedCount,
            totalRequested: inviteIds.length
        });
    } catch (err) {
        logger.error("BULK DELETE INVITES ERROR:", err);
        return res.status(500).json({ message: "Server error" });
    }
};

exports.cleanupExpiredInvites = async (req, res) => {
    try {
        const { workspaceId } = req.params;
        const userId = req.user?.sub;

        
        const workspace = await identity.workspaces.findById(workspaceId);
        if (!workspace) {
            return res.status(404).json({ message: "Workspace not found" });
        }

        
        const member = workspace.members.find(m => String(m.user) === String(userId));
        if (!member || (member.role !== "admin" && member.role !== "owner")) {
            return res.status(403).json({ message: "Only workspace admins can cleanup invites" });
        }

        const { invites: inviteStore } = require("../../identity/queries/auth");
        const result = await inviteStore.deleteExpiredPending(workspaceId, new Date());

        return res.json({
            message: `Successfully cleaned up ${result.deletedCount} expired invitation(s)`,
            deletedCount: result.deletedCount
        });
    } catch (err) {
        logger.error("CLEANUP EXPIRED INVITES ERROR:", err);
        return res.status(500).json({ message: "Server error" });
    }
};
