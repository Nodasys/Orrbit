import { z } from "zod";
import { CHANNEL_TYPES, LIMITS } from "../constants/limits.js";

export const createChannelSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1)
    .max(LIMITS.CHANNEL_NAME_MAX)
    .regex(/^[a-z0-9-_]+$/, "Channel name may only contain lowercase letters, numbers, dashes and underscores"),
  topic: z.string().trim().max(LIMITS.CHANNEL_TOPIC_MAX).nullable().optional(),
  type: z.enum(CHANNEL_TYPES).default("public"),
});

export const channelIdParamSchema = z.object({
  channelId: z.string().uuid(),
});

export type CreateChannelInput = z.infer<typeof createChannelSchema>;
