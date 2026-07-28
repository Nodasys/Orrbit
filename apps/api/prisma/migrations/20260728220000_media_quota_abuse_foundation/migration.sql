ALTER TYPE "MediaProcessingStatus" ADD VALUE IF NOT EXISTS 'quarantined';
ALTER TYPE "MediaProcessingStatus" ADD VALUE IF NOT EXISTS 'temporarily_unavailable';
ALTER TYPE "MediaProcessingStatus" ADD VALUE IF NOT EXISTS 'orphaned';
ALTER TYPE "MediaProcessingStatus" ADD VALUE IF NOT EXISTS 'deleted';

CREATE TYPE "MediaScanStatus" AS ENUM ('pending', 'clean', 'suspicious', 'rejected', 'unavailable', 'quarantined');
CREATE TYPE "MediaRetentionState" AS ENUM ('active', 'temporary', 'pending_deletion', 'deleted', 'orphaned');
CREATE TYPE "MediaQuotaScope" AS ENUM ('user', 'workspace', 'server');
CREATE TYPE "AbuseReportStatus" AS ENUM ('pending', 'reviewing', 'resolved', 'dismissed');

ALTER TABLE "MediaAttachment"
  ADD COLUMN "workspaceId" UUID,
  ADD COLUMN "scanStatus" "MediaScanStatus" NOT NULL DEFAULT 'pending',
  ADD COLUMN "scannedAt" TIMESTAMP(3),
  ADD COLUMN "scanError" VARCHAR(500),
  ADD COLUMN "retentionState" "MediaRetentionState" NOT NULL DEFAULT 'active';

UPDATE "MediaAttachment"
SET "scanStatus" = 'unavailable',
    "scanError" = 'Legacy upload: scan state was not recorded';

ALTER TABLE "MediaBlob"
  ADD COLUMN "encryptionState" TEXT NOT NULL DEFAULT 'external_unverified';

ALTER TABLE "MediaUploadSession"
  ADD COLUMN "workspaceId" UUID,
  ADD COLUMN "reservedSizeBytes" BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN "finalizedAt" TIMESTAMP(3),
  ADD COLUMN "cancelledAt" TIMESTAMP(3);

ALTER TABLE "MediaStorageSettings"
  ADD COLUMN "maxWorkspaceStorageBytes" BIGINT,
  ADD COLUMN "maxTemporaryBytes" BIGINT NOT NULL DEFAULT 2147483648,
  ADD COLUMN "maxUserDailyUploadBytes" BIGINT NOT NULL DEFAULT 2147483648,
  ADD COLUMN "maxWorkspaceDailyUploadBytes" BIGINT NOT NULL DEFAULT 10737418240;

ALTER TABLE "WorkspaceInvite"
  ADD COLUMN "codeCiphertext" TEXT,
  ADD COLUMN "codeIv" TEXT,
  ADD COLUMN "codeAuthTag" TEXT,
  ADD COLUMN "codeKeyVersion" INTEGER;

ALTER TABLE "DmReport"
  ADD COLUMN "channelMessageId" UUID,
  ADD COLUMN "workspaceId" UUID,
  ADD COLUMN "status" "AbuseReportStatus" NOT NULL DEFAULT 'pending',
  ADD COLUMN "reviewedById" UUID,
  ADD COLUMN "reviewedAt" TIMESTAMP(3),
  ADD COLUMN "resolutionNote" VARCHAR(1000);

CREATE INDEX "DmReport_workspaceId_createdAt_idx" ON "DmReport"("workspaceId", "createdAt");
CREATE INDEX "DmReport_status_createdAt_idx" ON "DmReport"("status", "createdAt");

CREATE TABLE "MediaUploadChunk" (
  "id" UUID NOT NULL,
  "uploadSessionId" UUID NOT NULL,
  "chunkIndex" INTEGER NOT NULL,
  "sizeBytes" INTEGER NOT NULL,
  "checksumSha256" TEXT NOT NULL,
  "storageKey" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MediaUploadChunk_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "MediaUploadChunk_uploadSessionId_fkey"
    FOREIGN KEY ("uploadSessionId") REFERENCES "MediaUploadSession"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "MediaUploadChunk_uploadSessionId_chunkIndex_key"
  ON "MediaUploadChunk"("uploadSessionId", "chunkIndex");
CREATE INDEX "MediaUploadChunk_uploadSessionId_createdAt_idx"
  ON "MediaUploadChunk"("uploadSessionId", "createdAt");

CREATE TABLE "MediaQuotaUsage" (
  "id" UUID NOT NULL,
  "scopeType" "MediaQuotaScope" NOT NULL,
  "scopeId" TEXT NOT NULL,
  "storedBytes" BIGINT NOT NULL DEFAULT 0,
  "reservedBytes" BIGINT NOT NULL DEFAULT 0,
  "uploadWindowStartedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "uploadWindowBytes" BIGINT NOT NULL DEFAULT 0,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MediaQuotaUsage_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "MediaQuotaUsage_scopeType_scopeId_key"
  ON "MediaQuotaUsage"("scopeType", "scopeId");
CREATE INDEX "MediaQuotaUsage_scopeType_storedBytes_idx"
  ON "MediaQuotaUsage"("scopeType", "storedBytes");

CREATE INDEX "MediaAttachment_workspaceId_createdAt_idx"
  ON "MediaAttachment"("workspaceId", "createdAt");
CREATE INDEX "MediaUploadSession_workspaceId_status_idx"
  ON "MediaUploadSession"("workspaceId", "status");
