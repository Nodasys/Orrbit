import { z } from "zod";
import { MEDIA_LIMITS } from "../constants/media.js";

export const createMediaUploadSessionSchema = z
  .object({
    dmConversationId: z.string().uuid().optional(),
    channelId: z.string().uuid().optional(),
    filename: z.string().trim().min(1).max(MEDIA_LIMITS.MAX_FILENAME_LENGTH),
    mimeType: z.string().trim().max(200).optional(),
    sizeBytes: z.number().int().positive().max(MEDIA_LIMITS.DEFAULT_MAX_VIDEO_BYTES),
    sendAsDocument: z.boolean().optional().default(false),
    spoiler: z.boolean().optional().default(false),
    /** Force voice-message processing path (Opus + waveform). */
    isVoiceMessage: z.boolean().optional().default(false),
    idempotencyKey: z.string().trim().min(8).max(128),
    chunked: z.boolean().optional().default(false),
    chunkSizeBytes: z
      .number()
      .int()
      .min(MEDIA_LIMITS.MIN_CHUNK_SIZE_BYTES)
      .max(MEDIA_LIMITS.MAX_CHUNK_SIZE_BYTES)
      .optional(),
  })
  .superRefine((value, ctx) => {
    if (value.dmConversationId && value.channelId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Provide either dmConversationId or channelId, not both",
        path: ["channelId"],
      });
    }
  });

export type CreateMediaUploadSessionInput = z.input<typeof createMediaUploadSessionSchema>;

export const completeChunkedUploadSchema = z.object({
  checksumSha256: z
    .string()
    .regex(/^[a-f0-9]{64}$/i)
    .optional(),
});

export type CompleteChunkedUploadInput = z.infer<typeof completeChunkedUploadSchema>;

export const mediaCaptionSchema = z.object({
  caption: z.string().trim().max(MEDIA_LIMITS.MAX_CAPTION_LENGTH).nullable().optional(),
});

export const attachMediaToMessageSchema = z.object({
  attachmentIds: z.array(z.string().uuid()).min(1).max(MEDIA_LIMITS.MAX_FILES_PER_MESSAGE),
  captions: z.array(z.string().trim().max(MEDIA_LIMITS.MAX_CAPTION_LENGTH).nullable()).optional(),
});

export type AttachMediaToMessageInput = z.infer<typeof attachMediaToMessageSchema>;
