import { z } from "zod";
import { isValidReactionEmoji } from "../utils/emoji.js";

export const toggleReactionSchema = z.object({
  emoji: z
    .string()
    .trim()
    .min(1)
    .max(32)
    .refine(isValidReactionEmoji, { message: "Invalid emoji" }),
  active: z.boolean().optional(),
});

export const reactionEmojiParamSchema = z.object({
  emojiUnified: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[0-9a-f]+(?:-[0-9a-f]+)*$/i, "Invalid emoji identifier"),
});

export type ToggleReactionInput = z.infer<typeof toggleReactionSchema>;
