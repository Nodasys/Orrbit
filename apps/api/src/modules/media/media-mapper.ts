import type { MediaAttachment, MediaCategory, MediaProcessingStatus } from "@prisma/client";
import type { MediaAttachmentDTO, MediaVariantKind } from "@orrbit/shared";
import { publicBaseUrl } from "../../config/env.js";

type AttachmentRow = MediaAttachment & {
  sortOrder?: number;
  caption?: string | null;
  isSpoiler?: boolean;
};

export function toMediaAttachmentDTO(row: AttachmentRow): MediaAttachmentDTO {
  const urls: Partial<Record<MediaVariantKind, string>> = {};
  const base = `${publicBaseUrl}/api/media/attachments/${row.id}`;
  if (row.primaryBlobId) urls.primary = `${base}/content?variant=primary`;
  if (row.thumbnailBlobId) urls.thumbnail = `${base}/content?variant=thumbnail`;
  if (row.previewBlobId) urls.preview = `${base}/content?variant=preview`;
  if (row.fullscreenBlobId) urls.fullscreen = `${base}/content?variant=fullscreen`;
  if (row.posterBlobId) urls.poster = `${base}/content?variant=poster`;
  if (row.compatibilityBlobId) urls.compatibility = `${base}/content?variant=compatibility`;
  if (row.originalBlobId) urls.original = `${base}/content?variant=original`;

  let waveform: number[] | null = null;
  if (Array.isArray(row.waveformJson)) {
    waveform = row.waveformJson as number[];
  }

  return {
    id: row.id,
    publicId: row.publicId,
    originalFilename: row.originalFilename,
    sanitizedFilename: row.sanitizedFilename,
    mimeType: row.detectedMimeType,
    mediaCategory: row.mediaCategory as MediaCategory as MediaAttachmentDTO["mediaCategory"],
    fileExtension: row.fileExtension,
    originalSizeBytes: Number(row.originalSizeBytes),
    optimizedSizeBytes: row.optimizedSizeBytes != null ? Number(row.optimizedSizeBytes) : null,
    compressionRatio: row.compressionRatio,
    width: row.width,
    height: row.height,
    durationMs: row.durationMs,
    status: row.status as MediaProcessingStatus as MediaAttachmentDTO["status"],
    progress: row.progress,
    processingError: row.processingError,
    sendAsDocument: row.sendAsDocument,
    isSpoiler: Boolean(row.isSpoiler),
    pageCount: row.pageCount,
    hasMacros: row.hasMacros,
    waveform,
    sortOrder: row.sortOrder,
    caption: row.caption ?? null,
    urls,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
