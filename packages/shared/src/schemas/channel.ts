import { z } from "zod";
import { CHANNEL_TYPES, LIMITS } from "../constants/limits.js";
import { CHANNEL_KINDS } from "../constants/voice.js";

export const createChannelSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1)
    .max(LIMITS.CHANNEL_NAME_MAX)
    .regex(
      /^[a-z0-9-_]+$/,
      "Channel name may only contain lowercase letters, numbers, dashes and underscores",
    ),
  topic: z.string().trim().max(LIMITS.CHANNEL_TOPIC_MAX).nullable().optional(),
  type: z.enum(CHANNEL_TYPES).default("public"),
  kind: z.enum(CHANNEL_KINDS).default("TEXT"),
  categoryId: z.string().uuid().nullable().optional(),
  position: z.number().int().min(0).max(10_000).default(0),
  userLimit: z.number().int().min(1).max(99).nullable().optional(),
  voiceBitrate: z.number().int().min(16_000).max(128_000).default(64_000),
  voiceRegion: z.string().trim().min(2).max(40).nullable().optional(),
  videoEnabled: z.boolean().default(true),
  screenShareEnabled: z.boolean().default(true),
  textChannelId: z.string().uuid().nullable().optional(),
});

export const channelIdParamSchema = z.object({
  channelId: z.string().uuid(),
});

export const channelCategorySchema = z.object({
  name: z.string().trim().min(1).max(80),
  position: z.number().int().min(0).max(10_000).default(0),
});

export const channelCategoryIdParamSchema = z.object({
  categoryId: z.string().uuid(),
});

export type ChannelCategoryInput = z.infer<typeof channelCategorySchema>;

export const updateChannelSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2)
      .max(32)
      .regex(
        /^[a-z0-9-_]+$/,
        "Channel name may only contain lowercase letters, numbers, dashes and underscores",
      )
      .optional(),
    topic: z.string().trim().max(200).nullable().optional(),
    type: z.enum(CHANNEL_TYPES).optional(),
    kind: z.enum(CHANNEL_KINDS).optional(),
    categoryId: z.string().uuid().nullable().optional(),
    position: z.number().int().min(0).max(10_000).optional(),
    userLimit: z.number().int().min(1).max(99).nullable().optional(),
    voiceBitrate: z.number().int().min(16_000).max(128_000).optional(),
    voiceRegion: z.string().trim().min(2).max(40).nullable().optional(),
    videoEnabled: z.boolean().optional(),
    screenShareEnabled: z.boolean().optional(),
    textChannelId: z.string().uuid().nullable().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field must be provided",
  });

export type UpdateChannelInput = z.infer<typeof updateChannelSchema>;

export type CreateChannelInput = z.infer<typeof createChannelSchema>;

export const channelPermissionOverrideSchema = z.object({
  subjectType: z.enum(["role", "member"]),
  subjectId: z.string().uuid(),
  permissions: z.record(z.boolean()).refine((value) => Object.keys(value).length <= 100),
});
export type ChannelPermissionOverrideInput = z.infer<typeof channelPermissionOverrideSchema>;
