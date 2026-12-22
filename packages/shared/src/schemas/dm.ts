import { z } from "zod";
import {
  DM_HISTORY_VISIBILITY,
  DM_LIMITS,
  DM_NOTIFICATION_MODES,
  DM_PRIVACY_AUDIENCES,
} from "../constants/dm.js";
import { temporaryPolicyInputSchema } from "./composer.js";

export const dmPrivacySettingsSchema = z.object({
  whoCanFindByUsername: z.enum(DM_PRIVACY_AUDIENCES).default("everyone"),
  whoCanFindByDisplayName: z.enum(DM_PRIVACY_AUDIENCES).default("shared_workspace"),
  whoCanSendContactRequest: z.enum(DM_PRIVACY_AUDIENCES).default("everyone"),
  whoCanMessageRequest: z.enum(DM_PRIVACY_AUDIENCES).default("shared_workspace"),
  whoCanSeeOnlineStatus: z.enum(DM_PRIVACY_AUDIENCES).default("shared_workspace"),
  whoCanSeeLastActive: z.enum(DM_PRIVACY_AUDIENCES).default("contacts"),
  whoCanSeeEmail: z.enum(DM_PRIVACY_AUDIENCES).default("nobody"),
  whoCanSeeJoinedAt: z.enum(DM_PRIVACY_AUDIENCES).default("shared_workspace"),
  whoCanSeeBiography: z.enum(DM_PRIVACY_AUDIENCES).default("shared_workspace"),
  whoCanSeeLinks: z.enum(DM_PRIVACY_AUDIENCES).default("shared_workspace"),
  /** Discord, GitHub, Steam… accounts linked to the profile. */
  whoCanSeeConnections: z.enum(DM_PRIVACY_AUDIENCES).default("shared_workspace"),
  /** What is playing on the computer, when sharing it is switched on. Also needs online status. */
  whoCanSeeListening: z.enum(DM_PRIVACY_AUDIENCES).default("shared_workspace"),
  /** On top of being allowed to message you. Contacts may add you unless this is "nobody". */
  whoCanAddToGroups: z.enum(DM_PRIVACY_AUDIENCES).default("everyone"),
  sendReadReceipts: z.boolean().default(true),
  sendTypingIndicators: z.boolean().default(true),
  showSharedWorkspaces: z.boolean().default(true),
  allowContactRequests: z.boolean().default(true),
});

export type DmPrivacySettings = z.infer<typeof dmPrivacySettingsSchema>;

export const resolveDirectConversationSchema = z.object({
  userId: z.string().uuid(),
});

export const createGroupConversationSchema = z.object({
  memberIds: z
    .array(z.string().uuid())
    .min(1)
    .max(DM_LIMITS.GROUP_MAX_MEMBERS - 1),
  name: z.string().trim().min(1).max(100).optional(),
  historyVisibility: z.enum(DM_HISTORY_VISIBILITY).optional(),
});

export const createDmMessageSchema = z
  .object({
    content: z.string().max(DM_LIMITS.MESSAGE_MAX_LENGTH).default(""),
    replyToMessageId: z.string().uuid().nullable().optional(),
    parentId: z.string().uuid().nullable().optional(),
    quotedMessageIds: z
      .array(z.string().uuid())
      .max(DM_LIMITS.MAX_QUOTATIONS)
      .optional()
      .default([]),
    clientMessageId: z.string().trim().min(8).max(128),
    attachmentIds: z.array(z.string().uuid()).max(10).optional().default([]),
    captions: z.array(z.string().trim().max(500).nullable()).max(10).optional(),
    attachmentSpoilers: z.array(z.boolean()).max(10).optional(),
    temporary: temporaryPolicyInputSchema.optional(),
  })
  .superRefine((value, ctx) => {
    const trimmed = value.content.trim();
    if (!trimmed && value.attachmentIds.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Message must include text or attachments",
        path: ["content"],
      });
    }
  });

export const updateDmMessageSchema = z.object({
  content: z.string().trim().min(1).max(DM_LIMITS.MESSAGE_MAX_LENGTH),
  expectedVersion: z.number().int().positive(),
});

export const listDmMessagesQuerySchema = z.object({
  before: z.string().uuid().optional(),
  after: z.string().uuid().optional(),
  around: z.string().uuid().optional(),
  parentId: z.string().uuid().nullable().optional(),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(DM_LIMITS.MESSAGE_PAGE_SIZE_MAX)
    .default(DM_LIMITS.MESSAGE_PAGE_SIZE),
});

export const forwardDmMessagesSchema = z.object({
  messageIds: z.array(z.string().uuid()).min(1).max(DM_LIMITS.MULTI_SELECT_LIMIT),
  destinationConversationIds: z.array(z.string().uuid()).min(1).max(10),
  withAttribution: z.boolean().optional().default(true),
});

export const dmThreadFollowSchema = z.object({
  muted: z.boolean().optional(),
});

export const listDmConversationsQuerySchema = z.object({
  filter: z.enum(["all", "unread", "requests", "groups", "archived"]).default("all"),
  cursor: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(DM_LIMITS.CONVERSATION_PAGE_SIZE),
});

export const markDmReadSchema = z.object({
  lastReadMessageId: z.string().uuid(),
});

export const dmDraftSchema = z.object({
  content: z.string().max(DM_LIMITS.DRAFT_MAX_LENGTH),
  replyToMessageId: z.string().uuid().nullable().optional(),
});

export const dmMuteSchema = z.object({
  /** 0 clears mute; otherwise minutes from now. */
  durationMinutes: z
    .number()
    .int()
    .min(0)
    .max(60 * 24 * 30),
  muteBadge: z.boolean().optional(),
  mode: z.enum(DM_NOTIFICATION_MODES).optional(),
});

export const dmNotificationSettingsSchema = z.object({
  mode: z.enum(DM_NOTIFICATION_MODES),
  mutedUntil: z.string().datetime().nullable().optional(),
  muteBadge: z.boolean().optional(),
});

export const toggleDmReactionSchema = z.object({
  emoji: z.string().trim().min(1).max(32),
});

export const dmSearchQuerySchema = z.object({
  q: z.string().trim().min(1).max(200),
  senderId: z.string().uuid().optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  onlyMine: z.coerce.boolean().optional(),
  repliesOnly: z.coerce.boolean().optional(),
  hasReactions: z.coerce.boolean().optional(),
  pinnedOnly: z.coerce.boolean().optional(),
  editedOnly: z.coerce.boolean().optional(),
  cursor: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(25),
});

export const contactRequestSchema = z.object({
  userId: z.string().uuid(),
});

export const globalUserSearchQuerySchema = z.object({
  q: z.string().trim().min(DM_LIMITS.USER_SEARCH_MIN_LENGTH).max(100),
  cursor: z.string().uuid().optional(),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(DM_LIMITS.USER_SEARCH_PAGE_SIZE)
    .default(DM_LIMITS.USER_SEARCH_PAGE_SIZE),
});

export const nicknameSchema = z.object({
  nickname: z.string().trim().min(1).max(DM_LIMITS.NICKNAME_MAX_LENGTH),
});

export const privateNoteSchema = z.object({
  note: z.string().trim().min(1).max(DM_LIMITS.NOTE_MAX_LENGTH),
});

export const updateGroupSchema = z.object({
  name: z.string().trim().min(1).max(100).nullable().optional(),
  historyVisibility: z.enum(DM_HISTORY_VISIBILITY).optional(),
});

export const groupMemberSchema = z.object({
  userId: z.string().uuid(),
});

export const dmTransferOwnershipSchema = z.object({
  userId: z.string().uuid(),
});

export const saveMessageSchema = z.object({
  note: z.string().trim().max(DM_LIMITS.NOTE_MAX_LENGTH).optional(),
});

export const dmReportSchema = z
  .object({
    reason: z.enum(["spam", "harassment", "impersonation", "scam", "illegal", "other"]),
    destination: z.literal("local_instance").default("local_instance"),
    comment: z.string().trim().max(1000).optional(),
    messageId: z.string().uuid().optional(),
    channelMessageId: z.string().uuid().optional(),
    targetUserId: z.string().uuid().optional(),
    contextMessageIds: z.array(z.string().uuid()).max(20).optional(),
  })
  .refine((value) => Boolean(value.messageId || value.channelMessageId || value.targetUserId), {
    message: "A message or user must be reported",
  });

export const dmConversationIdParamSchema = z.object({
  conversationId: z.string().uuid(),
});

export const dmMessageIdParamSchema = z.object({
  messageId: z.string().uuid(),
});

export type ResolveDirectConversationInput = z.infer<typeof resolveDirectConversationSchema>;
export type CreateGroupConversationInput = z.infer<typeof createGroupConversationSchema>;
export type CreateDmMessageInput = z.input<typeof createDmMessageSchema>;
export type UpdateDmMessageInput = z.infer<typeof updateDmMessageSchema>;
export type ListDmMessagesQuery = z.infer<typeof listDmMessagesQuerySchema>;
export type ListDmConversationsQuery = z.infer<typeof listDmConversationsQuerySchema>;
export type DmSearchQuery = z.infer<typeof dmSearchQuerySchema>;
export type GlobalUserSearchQuery = z.infer<typeof globalUserSearchQuerySchema>;
export type UpdateGroupConversationInput = z.infer<typeof updateGroupSchema>;
export type ForwardDmMessagesInput = z.input<typeof forwardDmMessagesSchema>;
