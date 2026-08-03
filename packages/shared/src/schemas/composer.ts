import { z } from "zod";
import {
  COMPOSER_LIMITS,
  TEMPORARY_DURATION_PRESETS_SEC,
  TEMPORARY_POLICY_KINDS,
} from "../constants/composer.js";
import { LIMITS } from "../constants/limits.js";
import { MEDIA_LIMITS } from "../constants/media.js";

export const temporaryPolicyInputSchema = z
  .object({
    kind: z.enum(TEMPORARY_POLICY_KINDS),
    durationSec: z
      .number()
      .int()
      .positive()
      .max(COMPOSER_LIMITS.MAX_TEMPORARY_LIFETIME_SECONDS)
      .optional(),
  })
  .superRefine((value, ctx) => {
    if (value.kind !== "view_once" && value.durationSec == null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "durationSec is required for timed temporary policies",
        path: ["durationSec"],
      });
    }
  });

export type TemporaryPolicyInput = z.infer<typeof temporaryPolicyInputSchema>;

export const createScheduledMessageSchema = z
  .object({
    channelId: z.string().uuid().optional(),
    dmConversationId: z.string().uuid().optional(),
    content: z.string().max(LIMITS.MESSAGE_MAX_LENGTH).default(""),
    parentId: z.string().uuid().nullable().optional(),
    replyToMessageId: z.string().uuid().nullable().optional(),
    quotedMessageIds: z
      .array(z.string().uuid())
      .max(LIMITS.MESSAGE_MAX_QUOTATIONS)
      .optional()
      .default([]),
    mentionedUserIds: z.array(z.string().uuid()).max(50).optional().default([]),
    mentionedChannelIds: z.array(z.string().uuid()).max(20).optional().default([]),
    attachmentIds: z
      .array(z.string().uuid())
      .max(MEDIA_LIMITS.MAX_FILES_PER_MESSAGE)
      .optional()
      .default([]),
    captions: z
      .array(z.string().trim().max(MEDIA_LIMITS.MAX_CAPTION_LENGTH).nullable())
      .max(MEDIA_LIMITS.MAX_FILES_PER_MESSAGE)
      .optional(),
    attachmentSpoilers: z.array(z.boolean()).max(MEDIA_LIMITS.MAX_FILES_PER_MESSAGE).optional(),
    clientMessageId: z.string().trim().min(8).max(128).optional(),
    scheduledFor: z.string().datetime(),
    timezone: z.string().trim().max(100).optional(),
    temporary: temporaryPolicyInputSchema.optional(),
    idempotencyKey: z.string().trim().min(8).max(128),
  })
  .superRefine((value, ctx) => {
    if (Boolean(value.channelId) === Boolean(value.dmConversationId)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Provide exactly one of channelId or dmConversationId",
        path: ["channelId"],
      });
    }
    if (!value.content.trim() && (value.attachmentIds?.length ?? 0) === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Scheduled message must include text or attachments",
        path: ["content"],
      });
    }
  });

export type CreateScheduledMessageInput = z.input<typeof createScheduledMessageSchema>;

export const updateScheduledMessageSchema = z.object({
  content: z.string().max(LIMITS.MESSAGE_MAX_LENGTH).optional(),
  scheduledFor: z.string().datetime().optional(),
  timezone: z.string().trim().max(100).nullable().optional(),
  replyToMessageId: z.string().uuid().nullable().optional(),
  quotedMessageIds: z.array(z.string().uuid()).max(LIMITS.MESSAGE_MAX_QUOTATIONS).optional(),
  attachmentIds: z.array(z.string().uuid()).max(MEDIA_LIMITS.MAX_FILES_PER_MESSAGE).optional(),
  captions: z
    .array(z.string().trim().max(MEDIA_LIMITS.MAX_CAPTION_LENGTH).nullable())
    .max(MEDIA_LIMITS.MAX_FILES_PER_MESSAGE)
    .optional(),
  attachmentSpoilers: z.array(z.boolean()).max(MEDIA_LIMITS.MAX_FILES_PER_MESSAGE).optional(),
  temporary: temporaryPolicyInputSchema.nullable().optional(),
});

export type UpdateScheduledMessageInput = z.infer<typeof updateScheduledMessageSchema>;

export const listScheduledMessagesQuerySchema = z.object({
  channelId: z.string().uuid().optional(),
  dmConversationId: z.string().uuid().optional(),
  status: z.enum(["scheduled", "failed", "all"]).optional().default("scheduled"),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export type ListScheduledMessagesQuery = z.infer<typeof listScheduledMessagesQuerySchema>;

export const channelDraftSchema = z.object({
  content: z.string().max(LIMITS.MESSAGE_MAX_LENGTH).default(""),
  replyToMessageId: z.string().uuid().nullable().optional(),
  draftKey: z.string().trim().min(1).max(64).default("main"),
});

export type ChannelDraftInput = z.input<typeof channelDraftSchema>;

export const openTemporaryMediaSchema = z.object({
  sessionId: z.string().trim().min(8).max(128).optional(),
});

export const TEMPORARY_PRESET_SECONDS = TEMPORARY_DURATION_PRESETS_SEC;
