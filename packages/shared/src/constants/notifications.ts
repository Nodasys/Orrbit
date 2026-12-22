/**
 * Central notification type registry.
 * Only types with a real Orrbit integration point are active.
 */

export const NOTIFICATION_PRIORITIES = ["low", "normal", "high", "urgent"] as const;
export type NotificationPriority = (typeof NOTIFICATION_PRIORITIES)[number];

export const NOTIFICATION_CATEGORIES = [
  "messaging",
  "membership",
  "collaboration",
  "security",
  "admin",
] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

export const NOTIFICATION_TYPES = {
  CHANNEL_MESSAGE: "CHANNEL_MESSAGE",
  DIRECT_MESSAGE: "DIRECT_MESSAGE",
  DM_MESSAGE_REQUEST: "DM_MESSAGE_REQUEST",
  DM_CONTACT_REQUEST: "DM_CONTACT_REQUEST",
  DM_CONTACT_ACCEPTED: "DM_CONTACT_ACCEPTED",
  PERSONAL_MENTION: "PERSONAL_MENTION",
  ROLE_MENTION: "ROLE_MENTION",
  EVERYONE_MENTION: "EVERYONE_MENTION",
  HERE_MENTION: "HERE_MENTION",
  MESSAGE_REPLY: "MESSAGE_REPLY",
  THREAD_REPLY: "THREAD_REPLY",
  FOLLOWED_CONVERSATION_REPLY: "FOLLOWED_CONVERSATION_REPLY",
  CONVERSATION_MENTION: "CONVERSATION_MENTION",
  INSTANCE_INVITATION: "INSTANCE_INVITATION",
  ROLE_ASSIGNED: "ROLE_ASSIGNED",
  ROLE_REMOVED: "ROLE_REMOVED",
  PERMISSIONS_CHANGED: "PERMISSIONS_CHANGED",
  THREAD_CREATED: "THREAD_CREATED",
  CHANNEL_ACCESS_GRANTED: "CHANNEL_ACCESS_GRANTED",
  NEW_ACCOUNT_LOGIN: "NEW_ACCOUNT_LOGIN",
  PASSWORD_CHANGED: "PASSWORD_CHANGED",
  SESSION_REVOKED: "SESSION_REVOKED",
  UPDATE_AVAILABLE: "UPDATE_AVAILABLE",
  BACKUP_FAILED: "BACKUP_FAILED",
  VOICE_CALL_INCOMING: "VOICE_CALL_INCOMING",
  VOICE_CALL_MISSED: "VOICE_CALL_MISSED",
  FEEDBACK_UPDATED: "FEEDBACK_UPDATED",
} as const;

export type NotificationType = (typeof NOTIFICATION_TYPES)[keyof typeof NOTIFICATION_TYPES];

/** @deprecated Prefer NOTIFICATION_TYPES */
export const NOTIFICATION_EVENT_TYPES = {
  MESSAGE_REPLY: NOTIFICATION_TYPES.MESSAGE_REPLY,
  THREAD_REPLY: NOTIFICATION_TYPES.THREAD_REPLY,
  MESSAGE_REACTION: "MESSAGE_REACTION",
} as const;

export type NotificationEventType =
  (typeof NOTIFICATION_EVENT_TYPES)[keyof typeof NOTIFICATION_EVENT_TYPES];

export interface NotificationTypeDefinition {
  type: NotificationType;
  category: NotificationCategory;
  priority: NotificationPriority;
  /** Counts toward the numeric taskbar / mention badge. */
  countsAsImportant: boolean;
  /** Persist a Notification row (ordinary channel activity often updates unread only). */
  persistByDefault: boolean;
  /** Active integration exists in Orrbit today. */
  implemented: boolean;
}

export const NOTIFICATION_TYPE_REGISTRY: Record<NotificationType, NotificationTypeDefinition> = {
  CHANNEL_MESSAGE: {
    type: "CHANNEL_MESSAGE",
    category: "messaging",
    priority: "low",
    countsAsImportant: false,
    persistByDefault: false,
    implemented: true,
  },
  DIRECT_MESSAGE: {
    type: "DIRECT_MESSAGE",
    category: "messaging",
    priority: "high",
    countsAsImportant: true,
    persistByDefault: true,
    implemented: true,
  },
  DM_MESSAGE_REQUEST: {
    type: "DM_MESSAGE_REQUEST",
    category: "messaging",
    priority: "normal",
    countsAsImportant: true,
    persistByDefault: true,
    implemented: true,
  },
  DM_CONTACT_REQUEST: {
    type: "DM_CONTACT_REQUEST",
    category: "membership",
    priority: "normal",
    countsAsImportant: true,
    persistByDefault: true,
    implemented: true,
  },
  DM_CONTACT_ACCEPTED: {
    type: "DM_CONTACT_ACCEPTED",
    category: "membership",
    priority: "normal",
    countsAsImportant: false,
    persistByDefault: true,
    implemented: true,
  },
  PERSONAL_MENTION: {
    type: "PERSONAL_MENTION",
    category: "messaging",
    priority: "high",
    countsAsImportant: true,
    persistByDefault: true,
    implemented: true,
  },
  ROLE_MENTION: {
    type: "ROLE_MENTION",
    category: "messaging",
    priority: "normal",
    countsAsImportant: true,
    persistByDefault: true,
    implemented: false,
  },
  EVERYONE_MENTION: {
    type: "EVERYONE_MENTION",
    category: "messaging",
    priority: "normal",
    countsAsImportant: true,
    persistByDefault: true,
    implemented: false,
  },
  HERE_MENTION: {
    type: "HERE_MENTION",
    category: "messaging",
    priority: "normal",
    countsAsImportant: true,
    persistByDefault: true,
    implemented: false,
  },
  MESSAGE_REPLY: {
    type: "MESSAGE_REPLY",
    category: "messaging",
    priority: "normal",
    countsAsImportant: true,
    persistByDefault: true,
    implemented: true,
  },
  THREAD_REPLY: {
    type: "THREAD_REPLY",
    category: "collaboration",
    priority: "normal",
    countsAsImportant: false,
    persistByDefault: true,
    implemented: true,
  },
  FOLLOWED_CONVERSATION_REPLY: {
    type: "FOLLOWED_CONVERSATION_REPLY",
    category: "collaboration",
    priority: "low",
    countsAsImportant: false,
    persistByDefault: true,
    implemented: true,
  },
  CONVERSATION_MENTION: {
    type: "CONVERSATION_MENTION",
    category: "messaging",
    priority: "high",
    countsAsImportant: true,
    persistByDefault: true,
    implemented: true,
  },
  INSTANCE_INVITATION: {
    type: "INSTANCE_INVITATION",
    category: "membership",
    priority: "normal",
    countsAsImportant: true,
    persistByDefault: true,
    implemented: true,
  },
  ROLE_ASSIGNED: {
    type: "ROLE_ASSIGNED",
    category: "membership",
    priority: "normal",
    countsAsImportant: false,
    persistByDefault: true,
    implemented: true,
  },
  ROLE_REMOVED: {
    type: "ROLE_REMOVED",
    category: "membership",
    priority: "normal",
    countsAsImportant: false,
    persistByDefault: true,
    implemented: true,
  },
  PERMISSIONS_CHANGED: {
    type: "PERMISSIONS_CHANGED",
    category: "membership",
    priority: "normal",
    countsAsImportant: false,
    persistByDefault: true,
    implemented: true,
  },
  THREAD_CREATED: {
    type: "THREAD_CREATED",
    category: "collaboration",
    priority: "low",
    countsAsImportant: false,
    persistByDefault: true,
    implemented: true,
  },
  CHANNEL_ACCESS_GRANTED: {
    type: "CHANNEL_ACCESS_GRANTED",
    category: "collaboration",
    priority: "normal",
    countsAsImportant: false,
    persistByDefault: true,
    implemented: true,
  },
  NEW_ACCOUNT_LOGIN: {
    type: "NEW_ACCOUNT_LOGIN",
    category: "security",
    priority: "high",
    countsAsImportant: true,
    persistByDefault: true,
    implemented: true,
  },
  PASSWORD_CHANGED: {
    type: "PASSWORD_CHANGED",
    category: "security",
    priority: "high",
    countsAsImportant: true,
    persistByDefault: true,
    implemented: true,
  },
  SESSION_REVOKED: {
    type: "SESSION_REVOKED",
    category: "security",
    priority: "high",
    countsAsImportant: true,
    persistByDefault: true,
    implemented: true,
  },
  UPDATE_AVAILABLE: {
    type: "UPDATE_AVAILABLE",
    category: "admin",
    priority: "normal",
    countsAsImportant: false,
    persistByDefault: true,
    implemented: true,
  },
  BACKUP_FAILED: {
    type: "BACKUP_FAILED",
    category: "admin",
    priority: "high",
    countsAsImportant: true,
    persistByDefault: true,
    implemented: true,
  },
  VOICE_CALL_INCOMING: {
    type: "VOICE_CALL_INCOMING",
    category: "messaging",
    priority: "urgent",
    countsAsImportant: true,
    persistByDefault: true,
    implemented: true,
  },
  VOICE_CALL_MISSED: {
    type: "VOICE_CALL_MISSED",
    category: "messaging",
    priority: "high",
    countsAsImportant: true,
    persistByDefault: true,
    implemented: true,
  },
  FEEDBACK_UPDATED: {
    type: "FEEDBACK_UPDATED",
    category: "admin",
    priority: "normal",
    countsAsImportant: false,
    persistByDefault: true,
    implemented: true,
  },
};

/** Dedup precedence: higher wins when one message triggers multiple reasons. */
export const NOTIFICATION_TYPE_PRECEDENCE: NotificationType[] = [
  "VOICE_CALL_INCOMING",
  "VOICE_CALL_MISSED",
  "PERSONAL_MENTION",
  "CONVERSATION_MENTION",
  "DIRECT_MESSAGE",
  "EVERYONE_MENTION",
  "HERE_MENTION",
  "ROLE_MENTION",
  "MESSAGE_REPLY",
  "THREAD_REPLY",
  "FOLLOWED_CONVERSATION_REPLY",
  "THREAD_CREATED",
  "CHANNEL_MESSAGE",
];

export const CHANNEL_NOTIFY_MODES = ["all", "mentions", "nothing", "inherit"] as const;
export type ChannelNotifyMode = (typeof CHANNEL_NOTIFY_MODES)[number];

export const WORKSPACE_NOTIFY_MODES = ["all", "mentions", "nothing", "inherit"] as const;
export type WorkspaceNotifyMode = (typeof WORKSPACE_NOTIFY_MODES)[number];

export const MUTE_DURATIONS_MINUTES = [15, 60, 180, 480, 1440] as const;

export const BADGE_IMPORTANT_CAP = 99;

export function formatImportantBadgeCount(count: number): string | null {
  if (count <= 0) return null;
  if (count > BADGE_IMPORTANT_CAP) return `${BADGE_IMPORTANT_CAP}+`;
  return String(count);
}

export function pickHighestPriorityType(types: NotificationType[]): NotificationType | null {
  for (const candidate of NOTIFICATION_TYPE_PRECEDENCE) {
    if (types.includes(candidate)) return candidate;
  }
  return types[0] ?? null;
}
