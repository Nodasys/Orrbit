export const DM_CONVERSATION_TYPES = ["DIRECT", "GROUP"] as const;
export type DmConversationType = (typeof DM_CONVERSATION_TYPES)[number];

export const DM_MEMBER_ROLES = ["OWNER", "MEMBER"] as const;
export type DmMemberRole = (typeof DM_MEMBER_ROLES)[number];

export const DM_HISTORY_VISIBILITY = ["FROM_JOIN", "ALL"] as const;
export type DmHistoryVisibility = (typeof DM_HISTORY_VISIBILITY)[number];

export const DM_MESSAGE_TYPES = ["text", "system"] as const;
export type DmMessageType = (typeof DM_MESSAGE_TYPES)[number];

export const DM_SYSTEM_KINDS = [
  "user_joined",
  "user_left",
  "user_added",
  "user_removed",
  "group_renamed",
  "ownership_transferred",
] as const;
export type DmSystemKind = (typeof DM_SYSTEM_KINDS)[number];

export const DM_REQUEST_STATUSES = ["PENDING", "ACCEPTED", "DECLINED", "BLOCKED"] as const;
export type DmRequestStatus = (typeof DM_REQUEST_STATUSES)[number];

export const CONTACT_STATUSES = ["pending", "accepted", "declined"] as const;
export type ContactStatus = (typeof CONTACT_STATUSES)[number];

export const DM_NOTIFICATION_MODES = [
  "default",
  "all",
  "muted",
  "no_sound",
  "hide_preview",
  "priority",
] as const;
export type DmNotificationMode = (typeof DM_NOTIFICATION_MODES)[number];

export const DM_PRIVACY_AUDIENCES = [
  "everyone",
  "shared_workspace",
  "contacts",
  "nobody",
] as const;
export type DmPrivacyAudience = (typeof DM_PRIVACY_AUDIENCES)[number];

export const DM_MUTE_DURATIONS_MINUTES = [15, 60, 180, 480, 1440] as const;

export const DM_LIMITS = {
  GROUP_MAX_MEMBERS: 25,
  MESSAGE_MAX_LENGTH: 4000,
  MESSAGE_PAGE_SIZE: 50,
  MESSAGE_PAGE_SIZE_MAX: 100,
  CONVERSATION_PAGE_SIZE: 40,
  DRAFT_MAX_LENGTH: 4000,
  NICKNAME_MAX_LENGTH: 64,
  NOTE_MAX_LENGTH: 2000,
  REQUEST_COOLDOWN_HOURS: 24,
  TYPING_TTL_SECONDS: 6,
  MULTI_SELECT_LIMIT: 20,
  MAX_QUOTATIONS: 20,
  MAX_REVISIONS: 50,
  QUOTE_EXCERPT_MAX: 280,
  USER_SEARCH_PAGE_SIZE: 20,
  USER_SEARCH_MAX_RESULTS: 100,
  USER_SEARCH_MIN_LENGTH: 3,
} as const;

export const DM_EDIT_HISTORY_VISIBILITIES = ["conversation", "author_admins"] as const;
export type DmEditHistoryVisibility = (typeof DM_EDIT_HISTORY_VISIBILITIES)[number];

export function directParticipantKey(userIdA: string, userIdB: string): string {
  return userIdA < userIdB ? `${userIdA}:${userIdB}` : `${userIdB}:${userIdA}`;
}
