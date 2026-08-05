import { z } from "zod";
import { CONVERSATION_MESSAGE_TYPES, CONVERSATION_STATUSES } from "../constants/conversations.js";
import { LIMITS } from "../constants/limits.js";
import { USER_PRESENCE_STATUSES } from "../constants/presence.js";

/** Payloads for client -> server socket events. Validated server-side. */
export const workspaceJoinPayloadSchema = z.object({
  workspaceId: z.string().uuid(),
});

export const channelJoinPayloadSchema = z.object({
  channelId: z.string().uuid(),
});

export const channelLeavePayloadSchema = z.object({
  channelId: z.string().uuid(),
});

export const messageSendPayloadSchema = z
  .object({
    channelId: z.string().uuid(),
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
    attachmentSpoilers: z.array(z.boolean()).max(10).optional(),
    captions: z.array(z.string().trim().max(500).nullable()).max(10).optional(),
    temporary: z
      .object({
        kind: z.enum(["view_once", "expire_after_duration", "expire_after_first_view"]),
        durationSec: z.number().int().positive().optional(),
      })
      .optional(),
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

export const threadRoomPayloadSchema = z.object({
  threadRootMessageId: z.string().uuid(),
});

export const threadReplySendPayloadSchema = threadRoomPayloadSchema.extend({
  channelId: z.string().uuid(),
  content: z.string().trim().min(1).max(LIMITS.MESSAGE_MAX_LENGTH),
  mentionedUserIds: z.array(z.string().uuid()).max(50).optional(),
  mentionedChannelIds: z.array(z.string().uuid()).max(20).optional(),
});

export const threadTypingPayloadSchema = threadRoomPayloadSchema.extend({
  channelId: z.string().uuid(),
});

export const reactionTogglePayloadSchema = z.object({
  messageId: z.string().uuid(),
  channelId: z.string().uuid(),
  emoji: z.string().trim().min(1).max(32),
});

export const typingPayloadSchema = z.object({
  channelId: z.string().uuid(),
});

export const presenceUpdatePayloadSchema = z.object({
  status: z.enum(USER_PRESENCE_STATUSES),
});

export const presenceManualUpdatePayloadSchema = presenceUpdatePayloadSchema;

export const presenceActivityUpdatePayloadSchema = z.object({
  activityState: z.enum(["active", "idle"] as const),
});

export const voiceStateUpdatePayloadSchema = z.object({
  channelId: z.string().uuid().nullable().optional(),
  callId: z.string().uuid().nullable().optional(),
  microphonePublished: z.boolean(),
  selfDeafened: z.boolean().optional(),
  cameraPublished: z.boolean(),
  screenSharePublished: z.boolean(),
  screenShareAudioPublished: z.boolean(),
  speaking: z.boolean(),
  connectionQuality: z.enum(["unknown", "poor", "good", "excellent"]),
});

export const conversationRoomPayloadSchema = z.object({
  conversationId: z.string().uuid(),
});

export const conversationMessageSendPayloadSchema = conversationRoomPayloadSchema.extend({
  content: z.string().trim().min(1).max(LIMITS.MESSAGE_MAX_LENGTH),
  type: z.enum(CONVERSATION_MESSAGE_TYPES).default("reply"),
  mentionedUserIds: z.array(z.string().uuid()).max(50).optional(),
});

export const conversationStatusUpdatePayloadSchema = conversationRoomPayloadSchema.extend({
  status: z.enum(CONVERSATION_STATUSES),
});

export const conversationAssignmentUpdatePayloadSchema = conversationRoomPayloadSchema
  .extend({
    assignedUserId: z.string().uuid().nullable().optional(),
    assignedTeamId: z.string().uuid().nullable().optional(),
  })
  .refine((data) => data.assignedUserId !== undefined || data.assignedTeamId !== undefined, {
    message: "At least one assignment field must be provided",
  });

export type WorkspaceJoinPayload = z.infer<typeof workspaceJoinPayloadSchema>;
export type ChannelJoinPayload = z.infer<typeof channelJoinPayloadSchema>;
export type MessageSendPayload = z.infer<typeof messageSendPayloadSchema>;
export type TypingPayload = z.infer<typeof typingPayloadSchema>;
export type PresenceUpdatePayload = z.infer<typeof presenceUpdatePayloadSchema>;
export type PresenceManualUpdatePayload = z.infer<typeof presenceManualUpdatePayloadSchema>;
export type PresenceActivityUpdatePayload = z.infer<typeof presenceActivityUpdatePayloadSchema>;
export type ConversationRoomPayload = z.infer<typeof conversationRoomPayloadSchema>;
export type ConversationMessageSendPayload = z.infer<typeof conversationMessageSendPayloadSchema>;
export type ConversationStatusUpdatePayload = z.infer<typeof conversationStatusUpdatePayloadSchema>;
export type ConversationAssignmentUpdatePayload = z.infer<
  typeof conversationAssignmentUpdatePayloadSchema
>;
