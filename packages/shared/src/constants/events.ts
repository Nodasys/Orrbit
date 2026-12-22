/**
 * Canonical Socket.IO event names shared between the API and the desktop app.
 * Using constants avoids typos and keeps both sides in sync.
 */
export const SOCKET_EVENTS = {
  // client -> server
  WORKSPACE_JOIN: "workspace:join",
  CHANNEL_JOIN: "channel:join",
  CHANNEL_LEAVE: "channel:leave",
  MESSAGE_SEND: "message:send",
  MESSAGE_TYPING_START: "message:typing:start",
  MESSAGE_TYPING_STOP: "message:typing:stop",
  PRESENCE_UPDATE: "presence:update",
  PRESENCE_HEARTBEAT: "presence:heartbeat",
  PRESENCE_MANUAL_UPDATE: "presence:manual:update",
  PRESENCE_ACTIVITY_UPDATE: "presence:activity:update",
  WORKSPACE_MEMBER_PRESENCE_UPDATED: "workspace:member_presence_updated",
  CONVERSATION_JOIN: "conversation:join",
  CONVERSATION_LEAVE: "conversation:leave",
  CONVERSATION_MESSAGE_SEND: "conversation:message:send",
  CONVERSATION_TYPING_START: "conversation:typing:start",
  CONVERSATION_TYPING_STOP: "conversation:typing:stop",
  CONVERSATION_STATUS_UPDATE: "conversation:status:update",
  CONVERSATION_ASSIGNMENT_UPDATE: "conversation:assignment:update",
  THREAD_JOIN: "thread:join",
  THREAD_LEAVE: "thread:leave",
  THREAD_REPLY_SEND: "thread:reply:send",
  THREAD_TYPING_START: "thread:typing:start",
  THREAD_TYPING_STOP: "thread:typing:stop",
  REACTION_TOGGLE: "reaction:toggle",

  // private messaging (client -> server)
  DM_JOIN: "dm:join",
  DM_LEAVE: "dm:leave",
  DM_MESSAGE_SEND: "dm:message:send",
  DM_TYPING_START: "dm:typing:start",
  DM_TYPING_STOP: "dm:typing:stop",
  DM_REACTION_TOGGLE: "dm:reaction:toggle",
  VOICE_STATE_UPDATE: "voice:state:update",

  // server -> client
  MESSAGE_NEW: "message:new",
  MESSAGE_UPDATED: "message:updated",
  MESSAGE_DELETED: "message:deleted",
  MESSAGE_PIN_UPDATED: "message.pin.updated",
  MESSAGE_SAVE_UPDATED: "message.save.updated",
  THREAD_REPLY_NEW: "thread:reply:new",
  THREAD_REPLY_UPDATED: "thread:reply:updated",
  THREAD_REPLY_DELETED: "thread:reply:deleted",
  THREAD_SUMMARY_UPDATED: "thread:summary:updated",
  THREAD_TYPING_UPDATE: "thread:typing:update",
  REACTION_UPDATED: "reaction:updated",
  TYPING_UPDATE: "typing:update",
  PRESENCE_UPDATED: "presence:updated",
  LISTENING_UPDATED: "presence:listening",
  LINKED_ACCOUNTS_UPDATED: "profile.linked_accounts_updated",
  CHANNEL_USER_JOINED: "channel:user_joined",
  CHANNEL_USER_LEFT: "channel:user_left",
  CONVERSATION_MESSAGE_NEW: "conversation:message:new",
  CONVERSATION_MESSAGE_UPDATED: "conversation:message:updated",
  CONVERSATION_STATUS_UPDATED: "conversation:status:updated",
  CONVERSATION_ASSIGNMENT_UPDATED: "conversation:assignment:updated",
  CONVERSATION_PRIORITY_UPDATED: "conversation:priority:updated",
  CONVERSATION_LABELS_UPDATED: "conversation:labels:updated",
  CONVERSATION_TYPING_UPDATE: "conversation:typing:update",

  // lifecycle
  ERROR: "orrbit:error",
  /** Server forces client disconnect after session revoke / account disable. */
  SESSION_FORCE_DISCONNECT: "session:force_disconnect",

  // system updates
  UPDATE_PROGRESS: "system:update:progress",

  // notifications + unread
  NOTIFICATION_CREATED: "notification:created",
  NOTIFICATION_UPDATED: "notification:updated",
  NOTIFICATION_READ: "notification:read",
  NOTIFICATION_DISMISSED: "notification:dismissed",
  UNREAD_STATE_UPDATED: "unread_state:updated",

  // private messaging (server -> client)
  DM_CONVERSATION_CREATED: "dm.conversation.created",
  DM_CONVERSATION_UPDATED: "dm.conversation.updated",
  DM_MESSAGE_CREATED: "dm.message.created",
  DM_MESSAGE_UPDATED: "dm.message.updated",
  DM_MESSAGE_DELETED: "dm.message.deleted",
  DM_REACTION_UPDATED: "dm.reaction.updated",
  DM_READ_STATE_UPDATED: "dm.read_state.updated",
  DM_TYPING_STARTED: "dm.typing.started",
  DM_TYPING_STOPPED: "dm.typing.stopped",
  DM_REQUEST_CREATED: "dm.request.created",
  DM_REQUEST_ACCEPTED: "dm.request.accepted",
  DM_REQUEST_DECLINED: "dm.request.declined",
  DM_CONTACT_UPDATED: "dm.contact.updated",
  DM_RELATIONSHIP_UPDATED: "dm.relationship.updated",
  PROFILE_UPDATED: "profile.updated",
  PROFILE_AVATAR_UPDATED: "profile.avatar_updated",
  PROFILE_STATUS_UPDATED: "profile.status_updated",
  DM_BLOCK_UPDATED: "dm.block.updated",
  DM_GROUP_MEMBER_ADDED: "dm.group.member_added",
  DM_GROUP_MEMBER_REMOVED: "dm.group.member_removed",
  DM_GROUP_UPDATED: "dm.group.updated",
  DM_PIN_UPDATED: "dm.pin.updated",
  DM_SAVE_UPDATED: "dm.save.updated",
  DM_THREAD_SUMMARY_UPDATED: "dm.thread.summary_updated",
  DM_THREAD_REPLY_CREATED: "dm.thread.reply_created",

  // voice/video calls (server -> client)
  VOICE_PRESENCE_UPDATED: "voice:presence:updated",
  VOICE_CALL_UPDATED: "voice:call:updated",
  VOICE_CALL_INCOMING: "voice:call:incoming",
  VOICE_MODERATION_UPDATED: "voice:moderation:updated",

  // media processing
  MEDIA_ATTACHMENT_UPDATED: "media.attachment.updated",
  MEDIA_DOCUMENT_READY: "media.document.ready",
  MEDIA_SEARCH_INDEXED: "media.search.indexed",
  BULK_DOWNLOAD_UPDATED: "media.bulk_download.updated",

  // composition: scheduled + temporary
  SCHEDULED_MESSAGE_UPDATED: "scheduled.message.updated",
  SCHEDULED_MESSAGE_SENT: "scheduled.message.sent",
  SCHEDULED_MESSAGE_FAILED: "scheduled.message.failed",
  TEMPORARY_MESSAGE_OPENED: "temporary.message.opened",
  TEMPORARY_MESSAGE_EXPIRED: "temporary.message.expired",

  // public system status (safe payloads only)
  STATUS_UPDATED: "status.updated",
  SYNC_EVENT: "sync:event",
  COMPATIBILITY_STATUS: "compatibility:status",
  FEATURE_FLAGS_CHANGED: "features:changed",
} as const;

export type SocketEventName = (typeof SOCKET_EVENTS)[keyof typeof SOCKET_EVENTS];
