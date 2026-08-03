import { z } from "zod";
import { CHANNEL_TYPES, LIMITS } from "../constants/limits.js";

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
});

export const channelIdParamSchema = z.object({
  channelId: z.string().uuid(),
});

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
