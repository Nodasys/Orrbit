export const CONVERSATION_STATUSES = [
  "open",
  "pending",
  "resolved",
  "archived",
] as const;
export type ConversationStatus = (typeof CONVERSATION_STATUSES)[number];

export const CONVERSATION_PRIORITIES = [
  "low",
  "normal",
  "high",
  "urgent",
] as const;
export type ConversationPriority = (typeof CONVERSATION_PRIORITIES)[number];

export const CONVERSATION_MESSAGE_TYPES = ["reply", "private_note"] as const;
export type ConversationMessageType =
  (typeof CONVERSATION_MESSAGE_TYPES)[number];

export const CONVERSATION_KINDS = [
  "internal_discussion",
  "support",
  "incident",
  "request",
  "escalation",
  "project",
] as const;
export type ConversationKind = (typeof CONVERSATION_KINDS)[number];

export const CONVERSATION_SOURCES = [
  "internal",
  "channel",
  "email",
  "api",
] as const;
export type ConversationSource = (typeof CONVERSATION_SOURCES)[number];

export const CONVERSATION_FILTERS = [
  "mine",
  "unassigned",
  "all",
  "mentions",
  "participating",
  "unattended",
] as const;
export type ConversationFilter = (typeof CONVERSATION_FILTERS)[number];

export const CONVERSATION_SORTS = [
  "last_activity",
  "oldest",
  "priority",
] as const;
export type ConversationSort = (typeof CONVERSATION_SORTS)[number];

export const WORKFLOW_COLOR_KEYS = [
  "slate",
  "blue",
  "cyan",
  "green",
  "amber",
  "orange",
  "red",
  "purple",
  "pink",
] as const;
export type WorkflowColorKey = (typeof WORKFLOW_COLOR_KEYS)[number];
