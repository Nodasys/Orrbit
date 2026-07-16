import type { MediaCategory } from "../constants/media.js";
import type {
  AttachmentSearchFilter,
  BulkDownloadStatus,
  ConversationContentTab,
  DataSaverMode,
  DocumentTaskStatus,
} from "../constants/discovery.js";
import type { MediaAttachmentDTO } from "./media-dto.js";

export interface DocumentCapabilitiesDTO {
  documentPreviewsEnabled: boolean;
  pdfPreviewEnabled: boolean;
  officePreviewEnabled: boolean;
  archivePreviewEnabled: boolean;
  documentSearchEnabled: boolean;
  ocrEnabled: boolean;
  bulkDownloadEnabled: boolean;
  bulkMaxItems: number;
  bulkMaxTotalBytes: number;
  bulkMaxArchiveBytes: number;
  dataSaverEnabled: boolean;
  lowBandwidthVideoVariantEnabled: boolean;
  largeDownloadWarningBytes: number;
  maxIndexedDocumentBytes: number;
  maxPdfPages: number;
  supportedIndexedFormats: string[];
  supportedPreviewFormats: string[];
  searchBackend: "postgres_fts";
}

export interface AttachmentRichMetaDTO {
  attachment: MediaAttachmentDTO;
  metadataStatus: DocumentTaskStatus;
  previewStatus: DocumentTaskStatus;
  textExtractStatus: DocumentTaskStatus;
  searchIndexStatus: DocumentTaskStatus;
  sheetCount: number | null;
  slideCount: number | null;
  archiveEntryCount: number | null;
  archiveUncompressedBytes: number | null;
  detectedLanguage: string | null;
  detectedCodeLanguage: string | null;
  previewExcerpt: string | null;
  extractedTextBytes: number | null;
  lastIndexedAt: string | null;
  messageId: string | null;
  conversationId: string | null;
  channelId: string | null;
  senderId: string | null;
  senderName: string | null;
  isSpoiler: boolean;
  isTemporary: boolean;
  isViewOnce: boolean;
}

export interface AttachmentTextExcerptDTO {
  attachmentId: string;
  status: DocumentTaskStatus;
  language: string | null;
  excerpt: string;
  totalChars: number;
  segments: Array<{
    id: string;
    kind: string;
    sequence: number;
    label: string | null;
    startRef: number | null;
    endRef: number | null;
    preview: string;
  }>;
}

export interface ConversationContentItemDTO {
  attachmentId: string | null;
  messageId: string;
  conversationId: string | null;
  channelId: string | null;
  senderId: string | null;
  senderName: string | null;
  createdAt: string;
  mediaCategory: MediaCategory | "link" | null;
  filename: string | null;
  mimeType: string | null;
  sizeBytes: number | null;
  durationMs: number | null;
  width: number | null;
  height: number | null;
  pageCount: number | null;
  url: string | null;
  domain: string | null;
  previewStatus: DocumentTaskStatus | null;
  searchIndexStatus: DocumentTaskStatus | null;
  isSpoiler: boolean;
  thumbnailUrl: string | null;
  attachment: MediaAttachmentDTO | null;
}

export interface ConversationContentPageDTO {
  tab: ConversationContentTab;
  items: ConversationContentItemDTO[];
  nextCursor: string | null;
}

export interface AttachmentSearchHitDTO {
  attachmentId: string | null;
  messageId: string | null;
  conversationId: string | null;
  channelId: string | null;
  senderId: string | null;
  senderName: string | null;
  createdAt: string | null;
  mediaCategory: MediaCategory | "link" | null;
  filename: string | null;
  excerpt: string;
  highlight: string;
  locationLabel: string | null;
  locationKind: string | null;
  locationRef: number | null;
  isSpoiler: boolean;
  isTemporary: boolean;
  searchIndexStatus: DocumentTaskStatus | null;
  rank: number;
}

export interface AttachmentSearchResultDTO {
  query: string;
  filter: AttachmentSearchFilter;
  hits: AttachmentSearchHitDTO[];
  nextCursor: string | null;
  indexingInProgress: boolean;
}

export interface BulkDownloadJobDTO {
  id: string;
  publicId: string;
  status: BulkDownloadStatus;
  progress: number;
  itemCount: number;
  totalSourceBytes: number;
  archiveBytes: number | null;
  archiveFilename: string | null;
  downloadUrl: string | null;
  error: string | null;
  createdAt: string;
  readyAt: string | null;
  expiresAt: string | null;
}

export interface DataSaverPreferencesDTO {
  mode: DataSaverMode;
  autoplayAnimatedMedia: boolean;
  autoplayVideos: boolean;
  preloadMedia: boolean;
  confirmLargeDownloads: boolean;
  largeDownloadThresholdBytes: number;
  showDocumentPreviews: boolean;
  documentContentSearchEnabled: boolean;
  preferredPreviewQuality: "thumbnail" | "preview" | "full";
}
