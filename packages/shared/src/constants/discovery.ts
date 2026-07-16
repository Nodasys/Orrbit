export const DOCUMENT_TASK_STATUSES = [
  "pending",
  "queued",
  "extracting",
  "indexing",
  "previewing",
  "ready",
  "partially_ready",
  "unsupported",
  "failed",
  "cancelled",
  "expired",
] as const;

export type DocumentTaskStatus = (typeof DOCUMENT_TASK_STATUSES)[number];

export const BULK_DOWNLOAD_STATUSES = [
  "pending",
  "preparing",
  "ready",
  "downloaded",
  "failed",
  "expired",
  "cancelled",
] as const;

export type BulkDownloadStatus = (typeof BULK_DOWNLOAD_STATUSES)[number];

export const DATA_SAVER_MODES = ["off", "automatic", "always"] as const;
export type DataSaverMode = (typeof DATA_SAVER_MODES)[number];

export const CONVERSATION_CONTENT_TABS = [
  "media",
  "documents",
  "links",
  "audio",
  "voice",
  "files",
] as const;

export type ConversationContentTab = (typeof CONVERSATION_CONTENT_TABS)[number];

export const ATTACHMENT_SEARCH_FILTERS = [
  "all",
  "media",
  "images",
  "videos",
  "audio",
  "voice",
  "documents",
  "pdf",
  "code",
  "archives",
  "links",
] as const;

export type AttachmentSearchFilter = (typeof ATTACHMENT_SEARCH_FILTERS)[number];

export const DISCOVERY_LIMITS = {
  MAX_EXTRACTED_TEXT_BYTES: 2 * 1024 * 1024,
  MAX_PDF_PAGES: 200,
  MAX_SPREADSHEET_CELLS: 50_000,
  MAX_PRESENTATION_SLIDES: 200,
  MAX_ARCHIVE_LIST_ENTRIES: 50,
  MAX_TEXT_PREVIEW_CHARS: 8_000,
  MAX_SEARCH_EXCERPT_CHARS: 180,
  MAX_SEARCH_RESULTS: 50,
  BULK_MAX_ITEMS: 100,
  BULK_MAX_TOTAL_BYTES: 500 * 1024 * 1024,
  BULK_MAX_ARCHIVE_BYTES: 600 * 1024 * 1024,
  BULK_MAX_JOBS_PER_USER: 3,
  BULK_RETENTION_SECONDS: 3_600,
  LARGE_DOWNLOAD_WARNING_BYTES: 25 * 1024 * 1024,
  BROWSE_PAGE_SIZE: 40,
} as const;

export const REDIS_BULK_QUEUE_KEY = "orrbit:bulk:jobs";

export const INDEXABLE_TEXT_EXTENSIONS = new Set([
  "txt",
  "md",
  "markdown",
  "csv",
  "tsv",
  "json",
  "xml",
  "yaml",
  "yml",
  "log",
  "html",
  "htm",
  "css",
  "js",
  "jsx",
  "ts",
  "tsx",
  "mjs",
  "cjs",
  "py",
  "rb",
  "go",
  "rs",
  "java",
  "kt",
  "c",
  "cc",
  "cpp",
  "h",
  "hpp",
  "cs",
  "php",
  "sh",
  "sql",
  "toml",
  "ini",
  "env",
  "dockerfile",
]);

export const OFFICE_EXTENSIONS = new Set([
  "doc",
  "docx",
  "xls",
  "xlsx",
  "ppt",
  "pptx",
  "docm",
  "xlsm",
  "pptm",
]);

export const ARCHIVE_EXTENSIONS = new Set([
  "zip",
  "tar",
  "gz",
  "tgz",
  "7z",
  "rar",
]);
