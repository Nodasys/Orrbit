import { z } from "zod";

export const workspaceSearchQuerySchema = z.object({
  q: z.string().trim().min(1).max(200),
  type: z
    .enum(["all", "messages", "channels", "conversations", "members", "links", "files"])
    .optional(),
  channelId: z.string().uuid().optional(),
  authorId: z.string().uuid().optional(),
  hasLink: z.coerce.boolean().optional(),
  hasFile: z.coerce.boolean().optional(),
  before: z.string().datetime().optional(),
  after: z.string().datetime().optional(),
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export type WorkspaceSearchQuery = z.infer<typeof workspaceSearchQuerySchema>;

export const createGifMessageSchema = z
  .object({
    provider: z.enum(["internal", "giphy", "custom"]),
    providerGifId: z.string().max(128).optional(),
    internalGifId: z.string().uuid().optional(),
    title: z.string().max(200).nullable().optional(),
    originalUrl: z.string().url().max(2000),
    previewUrl: z.string().url().max(2000),
    width: z.number().int().positive().max(4000).nullable().optional(),
    height: z.number().int().positive().max(4000).nullable().optional(),
    parentId: z.string().uuid().nullable().optional(),
  })
  .refine((value) => Boolean(value.providerGifId || value.internalGifId), {
    message: "Either providerGifId or internalGifId is required",
  });

export type CreateGifMessageInput = z.infer<typeof createGifMessageSchema>;
