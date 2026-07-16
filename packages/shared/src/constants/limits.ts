/** Shared limits and defaults used for validation on both client and server. */
export const LIMITS = {
  MESSAGE_MAX_LENGTH: 4000,
  MESSAGE_PAGE_SIZE: 50,
  MESSAGE_PAGE_SIZE_MAX: 100,
  MESSAGE_MULTI_SELECT_LIMIT: 20,
  MESSAGE_MAX_QUOTATIONS: 20,
  MESSAGE_QUOTE_EXCERPT_MAX: 280,
  MESSAGE_MAX_REVISIONS: 50,
  WORKSPACE_NAME_MAX: 80,
  CHANNEL_NAME_MAX: 80,
  CHANNEL_TOPIC_MAX: 512,
  CONVERSATION_TITLE_MAX: 160,
  CONVERSATION_DESCRIPTION_MAX: 4000,
  CONVERSATION_PAGE_SIZE: 30,
  CONVERSATION_PAGE_SIZE_MAX: 100,
  LABEL_NAME_MAX: 40,
  TEAM_NAME_MAX: 80,
  FOLDER_NAME_MAX: 80,
  DISPLAY_NAME_MAX: 60,
  PASSWORD_MIN: 12,
  PASSWORD_MAX: 128,
} as const;

export const CHANNEL_TYPES = ["public", "private"] as const;
export type ChannelType = (typeof CHANNEL_TYPES)[number];

import type { UserPresenceStatus } from "./presence.js";

/** @deprecated Use UserPresenceStatus for selection and DisplayPresenceStatus for display. */
export const PRESENCE_STATUSES = ["online", "away", "offline"] as const;
export type PresenceStatus = (typeof PRESENCE_STATUSES)[number];

export type { UserPresenceStatus };
