-- Media attachment system (independent entities + deduplicated blobs)

CREATE TYPE "MediaCategory" AS ENUM ('image', 'video', 'audio', 'voice', 'document', 'archive', 'other');
CREATE TYPE "MediaProcessingStatus" AS ENUM ('pending', 'uploading', 'queued', 'processing', 'ready', 'failed', 'cancelled', 'expired', 'pending_deletion');
CREATE TYPE "MediaJobType" AS ENUM ('process_image', 'process_video', 'process_audio', 'process_document', 'generate_compatibility', 'cleanup');

CREATE TABLE "MediaBlob" (
    "id" UUID NOT NULL,
    "checksumSha256" TEXT NOT NULL,
    "sizeBytes" BIGINT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "storageDriver" TEXT NOT NULL DEFAULT 'local',
    "referenceCount" INTEGER NOT NULL DEFAULT 0,
    "createdByUserId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "eligibleForDeletionAt" TIMESTAMP(3),
    CONSTRAINT "MediaBlob_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "MediaAttachment" (
    "id" UUID NOT NULL,
    "publicId" TEXT NOT NULL,
    "uploaderId" UUID NOT NULL,
    "dmConversationId" UUID,
    "originalFilename" TEXT NOT NULL,
    "sanitizedFilename" TEXT NOT NULL,
    "clientMimeType" TEXT,
    "detectedMimeType" TEXT NOT NULL,
    "mediaCategory" "MediaCategory" NOT NULL,
    "fileExtension" TEXT NOT NULL,
    "primaryBlobId" UUID,
    "thumbnailBlobId" UUID,
    "previewBlobId" UUID,
    "fullscreenBlobId" UUID,
    "posterBlobId" UUID,
    "originalBlobId" UUID,
    "compatibilityBlobId" UUID,
    "originalSizeBytes" BIGINT NOT NULL,
    "optimizedSizeBytes" BIGINT,
    "compressionRatio" DOUBLE PRECISION,
    "width" INTEGER,
    "height" INTEGER,
    "durationMs" INTEGER,
    "frameRate" DOUBLE PRECISION,
    "audioBitrate" INTEGER,
    "videoCodec" TEXT,
    "audioCodec" TEXT,
    "checksumSha256" TEXT NOT NULL,
    "perceptualHash" TEXT,
    "status" "MediaProcessingStatus" NOT NULL DEFAULT 'pending',
    "progress" INTEGER NOT NULL DEFAULT 0,
    "processingError" TEXT,
    "sendAsDocument" BOOLEAN NOT NULL DEFAULT false,
    "pageCount" INTEGER,
    "waveformJson" JSONB,
    "hasMacros" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),
    "referenceCount" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "MediaAttachment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "MediaMessageLink" (
    "id" UUID NOT NULL,
    "mediaAttachmentId" UUID NOT NULL,
    "dmMessageId" UUID,
    "channelMessageId" UUID,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "caption" VARCHAR(500),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MediaMessageLink_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "MediaUploadSession" (
    "id" UUID NOT NULL,
    "publicId" TEXT NOT NULL,
    "uploaderId" UUID NOT NULL,
    "dmConversationId" UUID,
    "idempotencyKey" TEXT NOT NULL,
    "clientFilename" TEXT NOT NULL,
    "clientMimeType" TEXT,
    "sendAsDocument" BOOLEAN NOT NULL DEFAULT false,
    "expectedSizeBytes" BIGINT NOT NULL,
    "receivedSizeBytes" BIGINT NOT NULL DEFAULT 0,
    "chunkSizeBytes" INTEGER,
    "totalChunks" INTEGER,
    "receivedChunkIndexes" JSONB NOT NULL DEFAULT '[]',
    "tempStorageKey" TEXT,
    "status" "MediaProcessingStatus" NOT NULL DEFAULT 'uploading',
    "mediaAttachmentId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "MediaUploadSession_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "MediaProcessingJob" (
    "id" UUID NOT NULL,
    "mediaAttachmentId" UUID NOT NULL,
    "jobType" "MediaJobType" NOT NULL,
    "status" "MediaProcessingStatus" NOT NULL DEFAULT 'queued',
    "progress" INTEGER NOT NULL DEFAULT 0,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 3,
    "lastError" TEXT,
    "payload" JSONB NOT NULL DEFAULT '{}',
    "lockedAt" TIMESTAMP(3),
    "lockedBy" TEXT,
    "runAfter" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "completedAt" TIMESTAMP(3),
    CONSTRAINT "MediaProcessingJob_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "MediaStorageSettings" (
    "id" UUID NOT NULL,
    "maxFileSizeBytes" BIGINT NOT NULL DEFAULT 104857600,
    "maxImageBytes" BIGINT NOT NULL DEFAULT 26214400,
    "maxVideoBytes" BIGINT NOT NULL DEFAULT 524288000,
    "maxAudioBytes" BIGINT NOT NULL DEFAULT 52428800,
    "maxDocumentBytes" BIGINT NOT NULL DEFAULT 104857600,
    "maxFilesPerMessage" INTEGER NOT NULL DEFAULT 10,
    "maxUserStorageBytes" BIGINT,
    "maxServerStorageBytes" BIGINT,
    "allowedExtensionsCsv" TEXT NOT NULL DEFAULT '',
    "blockedExtensionsCsv" TEXT NOT NULL DEFAULT 'exe,bat,cmd,com,msi,scr,js,vbs,ps1,dll',
    "imageQualityProfile" TEXT NOT NULL DEFAULT 'balanced',
    "videoQualityProfile" TEXT NOT NULL DEFAULT 'economy',
    "maxVideoResolution" INTEGER NOT NULL DEFAULT 1080,
    "maxVideoDurationSec" INTEGER NOT NULL DEFAULT 600,
    "av1Enabled" BOOLEAN NOT NULL DEFAULT false,
    "originalRetention" BOOLEAN NOT NULL DEFAULT false,
    "tempRetentionHours" INTEGER NOT NULL DEFAULT 1,
    "deletedGraceDays" INTEGER NOT NULL DEFAULT 7,
    "antivirusEnabled" BOOLEAN NOT NULL DEFAULT false,
    "storageWarningPercent" INTEGER NOT NULL DEFAULT 85,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MediaStorageSettings_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "MediaBlob_checksumSha256_key" ON "MediaBlob"("checksumSha256");
CREATE INDEX "MediaBlob_referenceCount_eligibleForDeletionAt_idx" ON "MediaBlob"("referenceCount", "eligibleForDeletionAt");
CREATE INDEX "MediaBlob_deletedAt_idx" ON "MediaBlob"("deletedAt");
CREATE INDEX "MediaBlob_storageKey_idx" ON "MediaBlob"("storageKey");

CREATE UNIQUE INDEX "MediaAttachment_publicId_key" ON "MediaAttachment"("publicId");
CREATE INDEX "MediaAttachment_uploaderId_createdAt_idx" ON "MediaAttachment"("uploaderId", "createdAt");
CREATE INDEX "MediaAttachment_dmConversationId_createdAt_idx" ON "MediaAttachment"("dmConversationId", "createdAt");
CREATE INDEX "MediaAttachment_status_createdAt_idx" ON "MediaAttachment"("status", "createdAt");
CREATE INDEX "MediaAttachment_checksumSha256_idx" ON "MediaAttachment"("checksumSha256");
CREATE INDEX "MediaAttachment_deletedAt_expiresAt_idx" ON "MediaAttachment"("deletedAt", "expiresAt");
CREATE INDEX "MediaAttachment_mediaCategory_idx" ON "MediaAttachment"("mediaCategory");

CREATE UNIQUE INDEX "MediaMessageLink_mediaAttachmentId_dmMessageId_key" ON "MediaMessageLink"("mediaAttachmentId", "dmMessageId");
CREATE INDEX "MediaMessageLink_dmMessageId_sortOrder_idx" ON "MediaMessageLink"("dmMessageId", "sortOrder");
CREATE INDEX "MediaMessageLink_channelMessageId_idx" ON "MediaMessageLink"("channelMessageId");

CREATE UNIQUE INDEX "MediaUploadSession_publicId_key" ON "MediaUploadSession"("publicId");
CREATE UNIQUE INDEX "MediaUploadSession_mediaAttachmentId_key" ON "MediaUploadSession"("mediaAttachmentId");
CREATE UNIQUE INDEX "MediaUploadSession_uploaderId_idempotencyKey_key" ON "MediaUploadSession"("uploaderId", "idempotencyKey");
CREATE INDEX "MediaUploadSession_status_expiresAt_idx" ON "MediaUploadSession"("status", "expiresAt");
CREATE INDEX "MediaUploadSession_uploaderId_createdAt_idx" ON "MediaUploadSession"("uploaderId", "createdAt");

CREATE INDEX "MediaProcessingJob_status_runAfter_idx" ON "MediaProcessingJob"("status", "runAfter");
CREATE INDEX "MediaProcessingJob_mediaAttachmentId_jobType_idx" ON "MediaProcessingJob"("mediaAttachmentId", "jobType");
CREATE INDEX "MediaProcessingJob_lockedAt_idx" ON "MediaProcessingJob"("lockedAt");

ALTER TABLE "MediaBlob" ADD CONSTRAINT "MediaBlob_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "MediaAttachment" ADD CONSTRAINT "MediaAttachment_uploaderId_fkey" FOREIGN KEY ("uploaderId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MediaAttachment" ADD CONSTRAINT "MediaAttachment_dmConversationId_fkey" FOREIGN KEY ("dmConversationId") REFERENCES "DmConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MediaAttachment" ADD CONSTRAINT "MediaAttachment_primaryBlobId_fkey" FOREIGN KEY ("primaryBlobId") REFERENCES "MediaBlob"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "MediaAttachment" ADD CONSTRAINT "MediaAttachment_thumbnailBlobId_fkey" FOREIGN KEY ("thumbnailBlobId") REFERENCES "MediaBlob"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "MediaAttachment" ADD CONSTRAINT "MediaAttachment_previewBlobId_fkey" FOREIGN KEY ("previewBlobId") REFERENCES "MediaBlob"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "MediaAttachment" ADD CONSTRAINT "MediaAttachment_fullscreenBlobId_fkey" FOREIGN KEY ("fullscreenBlobId") REFERENCES "MediaBlob"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "MediaAttachment" ADD CONSTRAINT "MediaAttachment_posterBlobId_fkey" FOREIGN KEY ("posterBlobId") REFERENCES "MediaBlob"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "MediaAttachment" ADD CONSTRAINT "MediaAttachment_originalBlobId_fkey" FOREIGN KEY ("originalBlobId") REFERENCES "MediaBlob"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "MediaAttachment" ADD CONSTRAINT "MediaAttachment_compatibilityBlobId_fkey" FOREIGN KEY ("compatibilityBlobId") REFERENCES "MediaBlob"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "MediaMessageLink" ADD CONSTRAINT "MediaMessageLink_mediaAttachmentId_fkey" FOREIGN KEY ("mediaAttachmentId") REFERENCES "MediaAttachment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MediaMessageLink" ADD CONSTRAINT "MediaMessageLink_dmMessageId_fkey" FOREIGN KEY ("dmMessageId") REFERENCES "DmMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "MediaUploadSession" ADD CONSTRAINT "MediaUploadSession_uploaderId_fkey" FOREIGN KEY ("uploaderId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MediaUploadSession" ADD CONSTRAINT "MediaUploadSession_dmConversationId_fkey" FOREIGN KEY ("dmConversationId") REFERENCES "DmConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MediaUploadSession" ADD CONSTRAINT "MediaUploadSession_mediaAttachmentId_fkey" FOREIGN KEY ("mediaAttachmentId") REFERENCES "MediaAttachment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "MediaProcessingJob" ADD CONSTRAINT "MediaProcessingJob_mediaAttachmentId_fkey" FOREIGN KEY ("mediaAttachmentId") REFERENCES "MediaAttachment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
