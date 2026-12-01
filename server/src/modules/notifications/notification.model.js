const mongoose = require('mongoose');

const NOTIFICATION_TYPES = [
    'mention',           
    'dm',                
    'task_assigned',     
    'task_comment',      
    'task_status',
    'task_due_soon',     
    'task_updated',
    'task_removed',
    'task_transfer',
    'note_shared',
    'note_reminder',     // "Remind me about this note" came due
    'message_reminder',  // "Remind me about this message" (or /remind @person) came due
    'design_review',     // features/design-review: requests, decisions, comments
    'member_joined',     
    'channel_pinned',    
    'channel_added',     // someone added you to a channel
    'huddle_started',    
    'missed_call',       // a DM / group-DM call rang and nobody answered on any device
    'schedule_created',  
    'meeting_reminder',  
    'meeting_recap',     // a call ended: "Meeting ended · View recap" (link to the meeting page)
    'reaction',          
    'thread_reply',      
    'thread_added',      // someone added you as a follower of a thread
    'integration_alert', 
    'ai_suggestion',     
    'digest',            
    'plan_limit',        // a free-plan limit stopped something (e.g. an invitee could not join)
];

const notificationSchema = new mongoose.Schema(
    {
        recipient: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            required: true,
            index: true,
        },
        workspaceId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Workspace',
            required: true,
            index: true,
        },
        type: {
            type: String,
            enum: NOTIFICATION_TYPES,
            required: true,
        },
        title: {
            type: String,
            required: true,
            maxlength: 200,
        },
        body: {
            type: String,
            default: '',
            maxlength: 500,
        },
        
        link: {
            type: String,
            default: null,
        },
        
        meta: {
            type: mongoose.Schema.Types.Mixed,
            default: {},
        },
        read: {
            type: Boolean,
            default: false,
            index: true,
        },
        
        channel: {
            type: String,
            enum: ['in-app', 'email', 'push'],
            default: 'in-app',
        },
        // Chat notifications for one conversation or thread share a key; unread ones are
        // grouped into a single row (see notificationService.groupKeyFor).
        groupKey: {
            type: String,
            default: null,
        },
        // Set once the offline-email job has handled this mention/DM (sent or skipped).
        emailedAt: {
            type: Date,
            default: null,
        },
    },
    { timestamps: true }
);

notificationSchema.index({ recipient: 1, workspaceId: 1, createdAt: -1 });

notificationSchema.index({ recipient: 1, workspaceId: 1, read: 1 });

notificationSchema.index({ recipient: 1, groupKey: 1, read: 1 });

notificationSchema.index({ type: 1, read: 1, emailedAt: 1, createdAt: 1 });

notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: 60 * 24 * 60 * 60 });

module.exports = mongoose.model('Notification', notificationSchema);
