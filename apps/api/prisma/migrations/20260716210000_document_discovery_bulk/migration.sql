-- Document discovery, search segments, bulk download archives

CREATE TYPE "DocumentTaskStatus" AS ENUM (
  'pending',
  'queued',
  'extracting',
  'indexing',
  'previewing',
  'ready',
  'partially_ready',
  'unsupported',
  'failed',
  'cancelled',
  'expired'
);

CREATE TYPE "BulkDownloadStatus" AS ENUM (
  'pending',
  'preparing',
  'ready',
  'downloaded',
  'failed',
  'expired',
  'cancelled'
);

CREATE TYPE "DocumentSegmentKind" AS ENUM (
  'page',
  'sheet',
  'slide',
  'line',
  'section',
  'full'
);

ALTER TYPE "MediaJobType" ADD VALUE 'extract_document_text';
ALTER TYPE "MediaJobType" ADD VALUE 'index_document_search';
ALTER TYPE "MediaJobType" ADD VALUE 'generate_document_preview';

ALTER TABLE "MediaAttachment"
  ADD COLUMN IF NOT EXISTS "sheetCount" INTEGER,
  ADD COLUMN IF NOT EXISTS "slideCount" INTEGER,
  ADD COLUMN IF NOT EXISTS "archiveEntryCount" INTEGER,
  ADD COLUMN IF NOT EXISTS "archiveUncompressedBytes" BIGINT,
  ADD COLUMN IF NOT EXISTS "detectedLanguage" TEXT,
  ADD COLUMN IF NOT EXISTS "detectedCodeLanguage" TEXT,
  ADD COLUMN IF NOT EXISTS "previewExcerpt" VARCHAR(500),
  ADD COLUMN IF NOT EXISTS "extractedTextBytes" INTEGER,
  ADD COLUMN IF NOT EXISTS "searchDocumentVersion" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "lastIndexedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "metadataStatus" "DocumentTaskStatus" NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS "previewStatus" "DocumentTaskStatus" NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS "textExtractStatus" "DocumentTaskStatus" NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS "searchIndexStatus" "DocumentTaskStatus" NOT NULL DEFAULT 'pending';

CREATE INDEX IF NOT EXISTS "MediaAttachment_searchIndexStatus_lastIndexedAt_idx"
  ON "MediaAttachment"("searchIndexStatus", "lastIndexedAt");
CREATE INDEX IF NOT EXISTS "MediaAttachment_textExtractStatus_idx"
  ON "MediaAttachment"("textExtractStatus");
CREATE INDEX IF NOT EXISTS "MediaAttachment_previewStatus_idx"
  ON "MediaAttachment"("previewStatus");

CREATE TABLE "DocumentExtract" (
  "id" UUID NOT NULL,
  "mediaAttachmentId" UUID NOT NULL,
  "checksumSha256" TEXT NOT NULL,
  "status" "DocumentTaskStatus" NOT NULL DEFAULT 'pending',
  "extractor" TEXT,
  "language" TEXT,
  "totalChars" INTEGER NOT NULL DEFAULT 0,
  "segmentCount" INTEGER NOT NULL DEFAULT 0,
  "error" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "indexedAt" TIMESTAMP(3),
  CONSTRAINT "DocumentExtract_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "DocumentExtract_mediaAttachmentId_key" ON "DocumentExtract"("mediaAttachmentId");
CREATE INDEX "DocumentExtract_checksumSha256_idx" ON "DocumentExtract"("checksumSha256");
CREATE INDEX "DocumentExtract_status_updatedAt_idx" ON "DocumentExtract"("status", "updatedAt");

ALTER TABLE "DocumentExtract"
  ADD CONSTRAINT "DocumentExtract_mediaAttachmentId_fkey"
  FOREIGN KEY ("mediaAttachmentId") REFERENCES "MediaAttachment"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "DocumentTextSegment" (
  "id" UUID NOT NULL,
  "documentExtractId" UUID NOT NULL,
  "kind" "DocumentSegmentKind" NOT NULL DEFAULT 'full',
  "sequence" INTEGER NOT NULL DEFAULT 0,
  "label" VARCHAR(200),
  "startRef" INTEGER,
  "endRef" INTEGER,
  "content" TEXT NOT NULL,
  "contentChars" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DocumentTextSegment_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "DocumentTextSegment_documentExtractId_sequence_idx"
  ON "DocumentTextSegment"("documentExtractId", "sequence");
CREATE INDEX "DocumentTextSegment_documentExtractId_kind_idx"
  ON "DocumentTextSegment"("documentExtractId", "kind");

ALTER TABLE "DocumentTextSegment"
  ADD CONSTRAINT "DocumentTextSegment_documentExtractId_fkey"
  FOREIGN KEY ("documentExtractId") REFERENCES "DocumentExtract"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

-- PostgreSQL FTS over extracted segments (simple config = language-agnostic).
ALTER TABLE "DocumentTextSegment" ADD COLUMN "search_vector" tsvector;
CREATE INDEX "DocumentTextSegment_search_vector_idx"
  ON "DocumentTextSegment" USING GIN ("search_vector");

CREATE TABLE "BulkDownloadJob" (
  "id" UUID NOT NULL,
  "publicId" TEXT NOT NULL,
  "ownerId" UUID NOT NULL,
  "dmConversationId" UUID,
  "channelId" UUID,
  "status" "BulkDownloadStatus" NOT NULL DEFAULT 'pending',
  "progress" INTEGER NOT NULL DEFAULT 0,
  "itemCount" INTEGER NOT NULL DEFAULT 0,
  "totalSourceBytes" BIGINT NOT NULL DEFAULT 0,
  "archiveBytes" BIGINT,
  "archiveStorageKey" TEXT,
  "archiveFilename" TEXT,
  "error" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "readyAt" TIMESTAMP(3),
  "expiresAt" TIMESTAMP(3),
  "cancelledAt" TIMESTAMP(3),
  "downloadedAt" TIMESTAMP(3),
  CONSTRAINT "BulkDownloadJob_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "BulkDownloadJob_publicId_key" ON "BulkDownloadJob"("publicId");
CREATE INDEX "BulkDownloadJob_ownerId_status_createdAt_idx"
  ON "BulkDownloadJob"("ownerId", "status", "createdAt");
CREATE INDEX "BulkDownloadJob_status_expiresAt_idx"
  ON "BulkDownloadJob"("status", "expiresAt");

ALTER TABLE "BulkDownloadJob"
  ADD CONSTRAINT "BulkDownloadJob_ownerId_fkey"
  FOREIGN KEY ("ownerId") REFERENCES "User"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "BulkDownloadJobItem" (
  "id" UUID NOT NULL,
  "jobId" UUID NOT NULL,
  "mediaAttachmentId" UUID NOT NULL,
  "archivePath" TEXT NOT NULL,
  "sizeBytes" BIGINT NOT NULL,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "included" BOOLEAN NOT NULL DEFAULT true,
  "skipReason" TEXT,
  CONSTRAINT "BulkDownloadJobItem_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "BulkDownloadJobItem_jobId_mediaAttachmentId_key"
  ON "BulkDownloadJobItem"("jobId", "mediaAttachmentId");
CREATE INDEX "BulkDownloadJobItem_jobId_sortOrder_idx"
  ON "BulkDownloadJobItem"("jobId", "sortOrder");

ALTER TABLE "BulkDownloadJobItem"
  ADD CONSTRAINT "BulkDownloadJobItem_jobId_fkey"
  FOREIGN KEY ("jobId") REFERENCES "BulkDownloadJob"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "BulkDownloadJobItem"
  ADD CONSTRAINT "BulkDownloadJobItem_mediaAttachmentId_fkey"
  FOREIGN KEY ("mediaAttachmentId") REFERENCES "MediaAttachment"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
