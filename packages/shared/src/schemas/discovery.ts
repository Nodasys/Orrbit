import { z } from "zod";
import {
  ATTACHMENT_SEARCH_FILTERS,
  CONVERSATION_CONTENT_TABS,
  DATA_SAVER_MODES,
  DISCOVERY_LIMITS,
} from "../constants/discovery.js";

export const conversationContentQuerySchema = z.object({
  tab: z.enum(CONVERSATION_CONTENT_TABS).default("media"),
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(DISCOVERY_LIMITS.BROWSE_PAGE_SIZE),
  senderId: z.string().uuid().optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
});

export const attachmentSearchQuerySchema = z.object({
  q: z.string().trim().min(1).max(200),
  filter: z.enum(ATTACHMENT_SEARCH_FILTERS).default("all"),
  conversationId: z.string().uuid().optional(),
  channelId: z.string().uuid().optional(),
  senderId: z.string().uuid().optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  cursor: z.string().optional(),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(DISCOVERY_LIMITS.MAX_SEARCH_RESULTS)
    .default(25),
});

export const documentSearchQuerySchema = z.object({
  q: z.string().trim().min(1).max(200),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const createBulkDownloadSchema = z
  .object({
    attachmentIds: z
      .array(z.string().uuid())
      .min(1)
      .max(DISCOVERY_LIMITS.BULK_MAX_ITEMS),
    dmConversationId: z.string().uuid().optional(),
    channelId: z.string().uuid().optional(),
  })
  .strict();

export const dataSaverPreferencesSchema = z
  .object({
    mode: z.enum(DATA_SAVER_MODES).default("automatic"),
    autoplayAnimatedMedia: z.boolean().default(true),
    autoplayVideos: z.boolean().default(false),
    preloadMedia: z.boolean().default(true),
    confirmLargeDownloads: z.boolean().default(true),
    largeDownloadThresholdBytes: z.coerce
      .number()
      .int()
      .positive()
      .default(DISCOVERY_LIMITS.LARGE_DOWNLOAD_WARNING_BYTES),
    showDocumentPreviews: z.boolean().default(true),
    documentContentSearchEnabled: z.boolean().default(true),
    preferredPreviewQuality: z.enum(["thumbnail", "preview", "full"]).default("preview"),
  })
  .strict();

export type ConversationContentQuery = z.infer<typeof conversationContentQuerySchema>;
export type AttachmentSearchQuery = z.infer<typeof attachmentSearchQuerySchema>;
export type DocumentSearchQuery = z.infer<typeof documentSearchQuerySchema>;
export type CreateBulkDownloadInput = z.infer<typeof createBulkDownloadSchema>;
export type DataSaverPreferencesInput = z.infer<typeof dataSaverPreferencesSchema>;
