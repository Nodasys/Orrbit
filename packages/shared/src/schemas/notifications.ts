import { z } from "zod";
import {
  CHANNEL_NOTIFY_MODES,
  MUTE_DURATIONS_MINUTES,
  NOTIFICATION_PRIORITIES,
  NOTIFICATION_TYPES,
  WORKSPACE_NOTIFY_MODES,
} from "../constants/notifications.js";

const notificationTypeSchema = z.enum(
  Object.values(NOTIFICATION_TYPES) as [string, ...string[]],
);

export const previewPrivacySchema = z.enum([
  "full",
  "sender_only",
  "generic",
]);

export const notificationPreferencesSchema = z
  .object({
    desktop: z.boolean().default(true),
    browser: z.boolean().default(false),
    sounds: z.boolean().default(true),
    mentionsOnly: z.boolean().default(false),
    directMessages: z.boolean().default(true),
    groupMessages: z.boolean().default(true),
    personalMentions: z.boolean().default(true),
    roleMentions: z.boolean().default(true),
    everyoneMentions: z.boolean().default(true),
    replies: z.boolean().default(true),
    followedConversations: z.boolean().default(true),
    workspace: z.boolean().default(true),
    calls: z.boolean().default(true),
    eventReminders: z.boolean().default(true),
    security: z.boolean().default(true),
    administrative: z.boolean().default(true),
    preview: z.boolean().default(true),
    previewPrivacy: previewPrivacySchema.default("full"),
    showWhileFocused: z.boolean().default(false),
    groupDesktopNotifications: z.boolean().default(true),
    showUnreadDot: z.boolean().default(true),
    showMentionCount: z.boolean().default(true),
    showTaskbarBadge: z.boolean().default(true),
    durationSeconds: z.number().int().min(1).max(60).default(5),
    suppressMentionsWhileMuted: z.boolean().default(false),
    doNotDisturb: z
      .object({
        enabled: z.boolean(),
        start: z.string().regex(/^\d{2}:\d{2}$/),
        end: z.string().regex(/^\d{2}:\d{2}$/),
        timeZone: z.string().max(100),
      })
      .nullable()
      .default(null),
    workspaceOverrides: z
      .record(
        z.string().uuid(),
        z.union([z.boolean(), z.enum(WORKSPACE_NOTIFY_MODES)]),
      )
      .default({}),
    channelOverrides: z
      .record(
        z.string().uuid(),
        z.union([z.boolean(), z.enum(CHANNEL_NOTIFY_MODES)]),
      )
      .default({}),
  })
  .strict();

export type NotificationPreferencesInput = z.infer<
  typeof notificationPreferencesSchema
>;

export const listNotificationsQuerySchema = z.object({
  cursor: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(25),
  tab: z.enum(["all", "mentions", "conversations"]).default("all"),
  unreadOnly: z.coerce.boolean().optional(),
});

export const notificationIdParamSchema = z.object({
  notificationId: z.string().uuid(),
});

export const markReadSchema = z
  .object({
    notificationIds: z.array(z.string().uuid()).min(1).max(100).optional(),
    all: z.boolean().optional(),
  })
  .strict()
  .refine((value) => Boolean(value.all || value.notificationIds?.length), {
    message: "Provide notificationIds or all=true",
  });

export const muteTargetSchema = z
  .object({
    minutes: z
      .union([
        z.literal(15),
        z.literal(60),
        z.literal(180),
        z.literal(480),
        z.literal(1440),
        z.null(),
      ])
      .default(60),
  })
  .strict();

export const workspaceNotifyOverrideSchema = z
  .object({
    mode: z.enum(WORKSPACE_NOTIFY_MODES),
  })
  .strict();

export const channelNotifyOverrideSchema = z
  .object({
    mode: z.enum(CHANNEL_NOTIFY_MODES),
  })
  .strict();

export const markChannelReadSchema = z
  .object({
    lastReadMessageId: z.string().uuid().optional(),
  })
  .strict()
  .default({});

export const followThreadSchema = z
  .object({
    following: z.boolean(),
  })
  .strict();

export const notificationDTOSchema = z.object({
  id: z.string().uuid(),
  type: notificationTypeSchema,
  priority: z.enum(NOTIFICATION_PRIORITIES),
  workspaceId: z.string().uuid().nullable(),
  channelId: z.string().uuid().nullable(),
  conversationId: z.string().uuid().nullable(),
  messageId: z.string().uuid().nullable(),
  actorUserId: z.string().uuid().nullable(),
  titleKey: z.string(),
  preview: z.string().nullable(),
  conversationSecurityMode: z
    .enum(["SERVER_ENCRYPTED", "END_TO_END_ENCRYPTED"])
    .nullable(),
  createdAt: z.string().datetime(),
  readAt: z.string().datetime().nullable(),
  dismissedAt: z.string().datetime().nullable(),
  countsAsImportant: z.boolean(),
  metadata: z.record(z.unknown()).default({}),
});

export type NotificationDTO = z.infer<typeof notificationDTOSchema>;

export const unreadBadgeChannelSchema = z.object({
  hasUnread: z.boolean(),
  importantCount: z.number().int().min(0),
});

export const unreadSummaryDTOSchema = z.object({
  global: unreadBadgeChannelSchema,
  workspaces: z.record(z.string().uuid(), unreadBadgeChannelSchema),
  channels: z.record(z.string().uuid(), unreadBadgeChannelSchema),
  conversations: z.record(z.string().uuid(), unreadBadgeChannelSchema),
  dmConversations: z.record(z.string().uuid(), unreadBadgeChannelSchema).default({}),
  importantUnreadCount: z.number().int().min(0),
  notificationUnreadCount: z.number().int().min(0),
});

export type UnreadSummaryDTO = z.infer<typeof unreadSummaryDTOSchema>;

export { MUTE_DURATIONS_MINUTES };
