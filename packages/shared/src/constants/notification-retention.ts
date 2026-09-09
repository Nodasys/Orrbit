/**
 * Central notification retention policy.
 * Cleanup deletes Notification rows only — never messages or conversations.
 */
export const NOTIFICATION_RETENTION = {
  /** Ordinary activity (messages, replies, mentions, calls). */
  transientDays: 30,
  /** Read activity eligible earlier than unread. */
  readTransientDays: 14,
  /** Security / account / system notices. */
  importantDays: 180,
  /** Soft-dismissed rows eligible for physical cleanup. */
  dismissedDays: 7,
  /** Max rows removed per cleanup pass. */
  batchSize: 200,
} as const;

export const SECURITY_NOTIFICATION_TYPES = [
  "NEW_ACCOUNT_LOGIN",
  "PASSWORD_CHANGED",
  "SESSION_REVOKED",
  "BACKUP_FAILED",
  "UPDATE_AVAILABLE",
] as const;

export type NotificationListTab =
  | "all"
  | "mentions"
  | "messages"
  | "calls"
  | "invites"
  | "other"
  | "conversations";

export const MESSAGE_NOTIFICATION_TYPES = [
  "CHANNEL_MESSAGE",
  "DIRECT_MESSAGE",
  "DM_MESSAGE_REQUEST",
  "MESSAGE_REPLY",
  "THREAD_REPLY",
  "FOLLOWED_CONVERSATION_REPLY",
  "THREAD_CREATED",
] as const;

export const MENTION_NOTIFICATION_TYPES = [
  "PERSONAL_MENTION",
  "ROLE_MENTION",
  "EVERYONE_MENTION",
  "HERE_MENTION",
  "CONVERSATION_MENTION",
] as const;

export const CALL_NOTIFICATION_TYPES = ["VOICE_CALL_INCOMING", "VOICE_CALL_MISSED"] as const;

export const INVITE_NOTIFICATION_TYPES = [
  "INSTANCE_INVITATION",
  "DM_CONTACT_REQUEST",
  "DM_CONTACT_ACCEPTED",
  "CHANNEL_ACCESS_GRANTED",
  "ROLE_ASSIGNED",
  "ROLE_REMOVED",
  "PERMISSIONS_CHANGED",
] as const;
