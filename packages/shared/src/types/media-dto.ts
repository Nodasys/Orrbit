import type { MediaCategory, MediaProcessingStatus, MediaVariantKind } from "../constants/media.js";
import type { DocumentTaskStatus } from "../constants/discovery.js";

export interface MediaAttachmentDTO {
  id: string;
  publicId: string;
  originalFilename: string;
  sanitizedFilename: string;
  mimeType: string;
  mediaCategory: MediaCategory;
  fileExtension: string;
  originalSizeBytes: number;
  optimizedSizeBytes: number | null;
  compressionRatio: number | null;
  width: number | null;
  height: number | null;
  durationMs: number | null;
  status: MediaProcessingStatus;
  progress: number;
  processingError: string | null;
  scanStatus?: "pending" | "clean" | "suspicious" | "rejected" | "unavailable" | "quarantined";
  retentionState?: "active" | "temporary" | "pending_deletion" | "deleted" | "orphaned";
  sendAsDocument: boolean;
  pageCount: number | null;
  sheetCount: number | null;
  slideCount: number | null;
  archiveEntryCount: number | null;
  archiveUncompressedBytes: number | null;
  hasMacros: boolean;
  waveform: number[] | null;
  metadataStatus: DocumentTaskStatus;
  previewStatus: DocumentTaskStatus;
  textExtractStatus: DocumentTaskStatus;
  searchIndexStatus: DocumentTaskStatus;
  detectedLanguage: string | null;
  detectedCodeLanguage: string | null;
  previewExcerpt: string | null;
  sortOrder?: number;
  caption?: string | null;
  isSpoiler?: boolean;
  urls: Partial<Record<MediaVariantKind, string>>;
  createdAt: string;
  updatedAt: string;
}

export interface MediaUploadSessionDTO {
  id: string;
  publicId: string;
  status: MediaProcessingStatus;
  expectedSizeBytes: number;
  receivedSizeBytes: number;
  chunkSizeBytes: number | null;
  totalChunks: number | null;
  receivedChunkIndexes: number[];
  expiresAt: string;
  attachment: MediaAttachmentDTO | null;
}

export interface MediaQuotaDTO {
  usedBytes: number;
  reservedBytes: number;
  maxUserBytes: number | null;
  workspaceUsedBytes: number;
  workspaceReservedBytes: number;
  maxWorkspaceBytes: number | null;
  maxServerBytes: number | null;
  serverUsedBytes: number;
  byCategory: Record<MediaCategory, number>;
  savedByCompressionBytes: number;
  savedByDedupBytes: number;
  queuedJobs: number;
  failedJobs: number;
}

export interface MediaStorageMetricsDTO extends MediaQuotaDTO {
  temporaryBytes: number;
  orphanedBytes: number;
  warningPercent: number;
  nearFull: boolean;
}
