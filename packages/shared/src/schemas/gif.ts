import { z } from "zod";

export const gifProviderModes = ["disabled", "internal", "giphy", "custom"] as const;

export const gifSafeSearchLevels = ["strict", "workplace", "moderate"] as const;

export const updateWorkspaceGifSettingsSchema = z.object({
  gifsEnabled: z.boolean().optional(),
  provider: z.enum(gifProviderModes).optional(),
  apiKey: z.string().max(256).optional(),
  clearApiKey: z.boolean().optional(),
  safeSearchLevel: z.enum(gifSafeSearchLevels).optional(),
  uploadsEnabled: z.boolean().optional(),
  requireApproval: z.boolean().optional(),
  searchLimitPerMinute: z.coerce.number().int().min(1).max(30).optional(),
  hourlyRequestCap: z.coerce.number().int().min(1).max(500).optional(),
  dailyRequestCap: z.coerce.number().int().min(1).max(5000).optional(),
  internalStorageLimitBytes: z.coerce.number().int().min(1_048_576).max(10_737_418_240).optional(),
});

export type UpdateWorkspaceGifSettingsInput = z.infer<
  typeof updateWorkspaceGifSettingsSchema
>;

export const workspaceGifQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  cursor: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(24),
});

export const updateWorkspaceGifSchema = z.object({
  title: z.string().trim().max(200).nullable().optional(),
  tags: z.array(z.string().trim().max(50)).max(20).optional(),
});

export type UpdateWorkspaceGifInput = z.infer<typeof updateWorkspaceGifSchema>;

export const gifFavoriteInputSchema = z.object({
  provider: z.enum(["internal", "giphy", "custom"]),
  providerGifId: z.string().max(128).optional(),
  internalGifId: z.string().uuid().optional(),
  gif: z
    .object({
      provider: z.string(),
      providerGifId: z.string(),
      internalGifId: z.string().nullable().optional(),
      title: z.string().nullable(),
      originalUrl: z.string().url(),
      previewUrl: z.string().url(),
      width: z.number().nullable(),
      height: z.number().nullable(),
    })
    .optional(),
});

export type GifFavoriteInput = z.infer<typeof gifFavoriteInputSchema>;

export const gifSearchQuerySchema = z.object({
  q: z.string().trim().min(2).max(100).optional(),
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(24),
});
