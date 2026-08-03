import { z } from "zod";
import { LIMITS } from "../constants/limits.js";
import { temporaryPolicyInputSchema } from "./composer.js";

export const createMessageSchema = z
  .object({
    content: z.string().max(LIMITS.MESSAGE_MAX_LENGTH).default(""),
    parentId: z.string().uuid().nullable().optional(),
    replyToMessageId: z.string().uuid().nullable().optional(),
    quotedMessageIds: z
      .array(z.string().uuid())
      .max(LIMITS.MESSAGE_MAX_QUOTATIONS)
      .optional()
      .default([]),
    mentionedUserIds: z.array(z.string().uuid()).max(50).optional(),
    mentionedChannelIds: z.array(z.string().uuid()).max(20).optional(),
    clientMessageId: z.string().trim().min(8).max(128).optional(),
    attachmentIds: z.array(z.string().uuid()).max(10).optional().default([]),
    captions: z.array(z.string().trim().max(500).nullable()).max(10).optional(),
    attachmentSpoilers: z.array(z.boolean()).max(10).optional(),
    temporary: temporaryPolicyInputSchema.optional(),
  })
  .superRefine((data, ctx) => {
    if (data.parentId && data.replyToMessageId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "A message cannot be both a thread reply and an inline reply",
      });
    }
    if (!data.content.trim() && (data.attachmentIds?.length ?? 0) === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Message must include text or attachments",
        path: ["content"],
      });
    }
  });

export const updateMessageSchema = z.object({
  content: z.string().trim().min(1).max(LIMITS.MESSAGE_MAX_LENGTH),
  expectedVersion: z.number().int().positive(),
});

export const listMessagesQuerySchema = z.object({
  // Cursor pagination: fetch messages created before this message id.
  before: z.string().uuid().optional(),
  // Fetch messages created after this message id (for sync after reconnect).
  after: z.string().uuid().optional(),
  around: z.string().uuid().optional(),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(LIMITS.MESSAGE_PAGE_SIZE_MAX)
    .default(LIMITS.MESSAGE_PAGE_SIZE),
  // Simple Postgres text search over message content.
  search: z.string().trim().min(1).max(200).optional(),
});

export const forwardChannelMessagesSchema = z.object({
  messageIds: z.array(z.string().uuid()).min(1).max(LIMITS.MESSAGE_MULTI_SELECT_LIMIT),
  destinationChannelIds: z.array(z.string().uuid()).min(1).max(10),
  withAttribution: z.boolean().optional().default(true),
});

export const saveChannelMessageSchema = z.object({
  note: z.string().trim().max(2000).optional(),
});

export const listThreadRepliesQuerySchema = z.object({
  before: z.string().uuid().optional(),
  after: z.string().uuid().optional(),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(LIMITS.MESSAGE_PAGE_SIZE_MAX)
    .default(LIMITS.MESSAGE_PAGE_SIZE),
});

export const messageIdParamSchema = z.object({
  messageId: z.string().uuid(),
});

export type CreateMessageInput = z.input<typeof createMessageSchema>;
export type ListThreadRepliesQuery = z.infer<typeof listThreadRepliesQuerySchema>;
export type UpdateMessageInput = z.infer<typeof updateMessageSchema>;
export type ListMessagesQuery = z.infer<typeof listMessagesQuerySchema>;
export type ForwardChannelMessagesInput = z.input<typeof forwardChannelMessagesSchema>;
