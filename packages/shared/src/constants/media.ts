export const MEDIA_CATEGORIES = [
  "image",
  "video",
  "audio",
  "voice",
  "document",
  "archive",
  "other",
] as const;

export type MediaCategory = (typeof MEDIA_CATEGORIES)[number];

export const MEDIA_PROCESSING_STATUSES = [
  "pending",
  "uploading",
  "queued",
  "processing",
  "ready",
  "quarantined",
  "temporarily_unavailable",
  "failed",
  "cancelled",
  "expired",
  "pending_deletion",
  "orphaned",
  "deleted",
] as const;

export type MediaProcessingStatus = (typeof MEDIA_PROCESSING_STATUSES)[number];

export const MEDIA_VARIANT_KINDS = [
  "primary",
  "thumbnail",
  "preview",
  "fullscreen",
  "poster",
  "compatibility",
  "original",
] as const;

export type MediaVariantKind = (typeof MEDIA_VARIANT_KINDS)[number];

export const MEDIA_LIMITS = {
  MAX_FILES_PER_MESSAGE: 10,
  MAX_FILENAME_LENGTH: 200,
  MAX_CAPTION_LENGTH: 500,
  MAX_CHUNK_SIZE_BYTES: 5 * 1024 * 1024,
  MIN_CHUNK_SIZE_BYTES: 256 * 1024,
  DEFAULT_MAX_FILE_BYTES: 100 * 1024 * 1024,
  DEFAULT_MAX_IMAGE_BYTES: 25 * 1024 * 1024,
  DEFAULT_MAX_VIDEO_BYTES: 500 * 1024 * 1024,
  DEFAULT_MAX_AUDIO_BYTES: 50 * 1024 * 1024,
  DEFAULT_MAX_DOCUMENT_BYTES: 100 * 1024 * 1024,
  IMAGE_THUMBNAIL_DIMENSION: 256,
  IMAGE_PREVIEW_DIMENSION: 1080,
  IMAGE_FULLSCREEN_DIMENSION: 2048,
  IMAGE_PROFILE_DIMENSION: 512,
  IMAGE_MAX_INPUT_DIMENSION: 12_000,
  IMAGE_MAX_PIXELS: 40_000_000,
  VIDEO_MAX_RESOLUTION: 1080,
  VIDEO_MAX_FPS: 30,
  VIDEO_MAX_DURATION_SEC: 600,
  ARCHIVE_MAX_ENTRIES: 10_000,
  ARCHIVE_MAX_UNCOMPRESSED_RATIO: 100,
  DOCUMENT_MAX_PAGES: 200,
  SPREADSHEET_MAX_CELLS: 50_000,
  PRESENTATION_MAX_SLIDES: 200,
  EXTRACTED_TEXT_MAX_BYTES: 2 * 1024 * 1024,
} as const;

export const MEDIA_BLOCKED_EXTENSIONS = [
  "exe",
  "bat",
  "cmd",
  "com",
  "msi",
  "scr",
  "js",
  "vbs",
  "ps1",
  "dll",
  "apk",
  "dmg",
  "app",
  "hta",
  "cpl",
  "jar",
] as const;

export const MEDIA_INLINE_SAFE_MIME = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
  "image/gif",
  "video/mp4",
  "video/webm",
  "audio/mpeg",
  "audio/mp4",
  "audio/ogg",
  "audio/webm",
  "audio/wav",
  "application/pdf",
]);

export const REDIS_MEDIA_QUEUE_KEY = "orrbit:media:jobs";
export const REDIS_MEDIA_NOTIFY_CHANNEL = "orrbit:media:events";
