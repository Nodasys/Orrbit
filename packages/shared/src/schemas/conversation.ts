import { z } from "zod";
import {
  CONVERSATION_FILTERS,
  CONVERSATION_KINDS,
  CONVERSATION_MESSAGE_TYPES,
  CONVERSATION_PRIORITIES,
  CONVERSATION_SORTS,
  CONVERSATION_SOURCES,
  CONVERSATION_STATUSES,
} from "../constants/conversations.js";
import { LIMITS } from "../constants/limits.js";

const uuid = z.string().uuid();

export const conversationIdParamSchema = z.object({
  conversationId: uuid,
});

export const conversationLabelParamsSchema = conversationIdParamSchema.extend({
  labelId: uuid,
});

export const createConversationSchema = z.object({
  workspaceId: uuid,
  title: z.string().trim().min(1).max(LIMITS.CONVERSATION_TITLE_MAX),
  description: z
    .string()
    .trim()
    .max(LIMITS.CONVERSATION_DESCRIPTION_MAX)
    .nullable()
    .optional(),
  kind: z.enum(CONVERSATION_KINDS).default("internal_discussion"),
  source: z.enum(CONVERSATION_SOURCES).default("internal"),
  priority: z.enum(CONVERSATION_PRIORITIES).default("normal"),
  assignedUserId: uuid.nullable().optional(),
  assignedTeamId: uuid.nullable().optional(),
  folderId: uuid.nullable().optional(),
  channelId: uuid.nullable().optional(),
  participantIds: z.array(uuid).max(100).default([]),
  labelIds: z.array(uuid).max(25).default([]),
  dueAt: z.string().datetime().nullable().optional(),
  initialMessage: z
    .string()
    .trim()
    .min(1)
    .max(LIMITS.MESSAGE_MAX_LENGTH)
    .optional(),
});

export const updateConversationSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1)
      .max(LIMITS.CONVERSATION_TITLE_MAX)
      .optional(),
    description: z
      .string()
      .trim()
      .max(LIMITS.CONVERSATION_DESCRIPTION_MAX)
      .nullable()
      .optional(),
    kind: z.enum(CONVERSATION_KINDS).optional(),
    source: z.enum(CONVERSATION_SOURCES).optional(),
    folderId: uuid.nullable().optional(),
    channelId: uuid.nullable().optional(),
    dueAt: z.string().datetime().nullable().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided",
  });

export const listConversationsQuerySchema = z.object({
  workspaceId: uuid,
  filter: z.enum(CONVERSATION_FILTERS).default("all"),
  status: z.enum(CONVERSATION_STATUSES).optional(),
  priority: z.enum(CONVERSATION_PRIORITIES).optional(),
  assignedUserId: uuid.optional(),
  assignedTeamId: uuid.optional(),
  folderId: uuid.optional(),
  labelId: uuid.optional(),
  kind: z.enum(CONVERSATION_KINDS).optional(),
  source: z.enum(CONVERSATION_SOURCES).optional(),
  search: z.string().trim().min(1).max(200).optional(),
  sort: z.enum(CONVERSATION_SORTS).default("last_activity"),
  before: uuid.optional(),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(LIMITS.CONVERSATION_PAGE_SIZE_MAX)
    .default(LIMITS.CONVERSATION_PAGE_SIZE),
});

export const createConversationMessageSchema = z.object({
  content: z.string().trim().min(1).max(LIMITS.MESSAGE_MAX_LENGTH),
  type: z.enum(CONVERSATION_MESSAGE_TYPES).default("reply"),
  mentionedUserIds: z.array(uuid).max(50).optional(),
});

export const listConversationMessagesQuerySchema = z.object({
  before: uuid.optional(),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(LIMITS.MESSAGE_PAGE_SIZE_MAX)
    .default(LIMITS.MESSAGE_PAGE_SIZE),
});

export const assignConversationSchema = z
  .object({
    assignedUserId: uuid.nullable().optional(),
    assignedTeamId: uuid.nullable().optional(),
  })
  .refine(
    (data) =>
      data.assignedUserId !== undefined || data.assignedTeamId !== undefined,
    { message: "At least one assignment field must be provided" },
  );

export const updateConversationStatusSchema = z.object({
  status: z.enum(CONVERSATION_STATUSES),
});

export const updateConversationPrioritySchema = z.object({
  priority: z.enum(CONVERSATION_PRIORITIES),
});

export const addConversationLabelSchema = z.object({
  labelId: uuid,
});

export const updateConversationParticipantsSchema = z.object({
  participantIds: z.array(uuid).max(100),
});

export type CreateConversationInput = z.infer<
  typeof createConversationSchema
>;
export type UpdateConversationInput = z.infer<
  typeof updateConversationSchema
>;
export type ListConversationsQuery = z.infer<
  typeof listConversationsQuerySchema
>;
export type CreateConversationMessageInput = z.infer<
  typeof createConversationMessageSchema
>;
export type ListConversationMessagesQuery = z.infer<
  typeof listConversationMessagesQuerySchema
>;
export type AssignConversationInput = z.infer<
  typeof assignConversationSchema
>;
export type UpdateConversationStatusInput = z.infer<
  typeof updateConversationStatusSchema
>;
export type UpdateConversationPriorityInput = z.infer<
  typeof updateConversationPrioritySchema
>;
export type AddConversationLabelInput = z.infer<
  typeof addConversationLabelSchema
>;
export type UpdateConversationParticipantsInput = z.infer<
  typeof updateConversationParticipantsSchema
>;
