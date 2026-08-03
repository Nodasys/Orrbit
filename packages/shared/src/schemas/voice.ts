import { z } from "zod";
import { VOICE_CALL_MODES, VOICE_MODERATION_ACTIONS } from "../constants/voice.js";

export const voiceChannelConfigSchema = z.object({
  kind: z.enum(["VOICE", "STAGE"]),
  categoryId: z.string().uuid().nullable().optional(),
  position: z.number().int().min(0).max(10_000).default(0),
  userLimit: z.number().int().min(1).max(99).nullable().optional(),
  voiceBitrate: z.number().int().min(16_000).max(128_000).default(64_000),
  voiceRegion: z.string().trim().min(2).max(40).nullable().optional(),
  videoEnabled: z.boolean().default(true),
  screenShareEnabled: z.boolean().default(true),
  textChannelId: z.string().uuid().nullable().optional(),
});

export const voiceChannelIdParamSchema = z.object({ channelId: z.string().uuid() });
export const voiceCallIdParamSchema = z.object({ callId: z.string().uuid() });

export const startVoiceCallSchema = z.object({ mode: z.enum(VOICE_CALL_MODES).default("VOICE") });

export const voiceModerationSchema = z
  .object({
    action: z.enum(VOICE_MODERATION_ACTIONS),
    targetUserId: z.string().uuid(),
    destinationChannelId: z.string().uuid().optional(),
  })
  .superRefine((value, ctx) => {
    if (value.action === "move" && !value.destinationChannelId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["destinationChannelId"],
        message: "A destination voice channel is required",
      });
    }
  });

export type VoiceModerationInput = z.infer<typeof voiceModerationSchema>;
