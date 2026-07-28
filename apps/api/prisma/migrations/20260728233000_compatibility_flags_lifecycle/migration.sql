ALTER TYPE "ExportStatus" ADD VALUE IF NOT EXISTS 'processing';
ALTER TYPE "AccountState" ADD VALUE IF NOT EXISTS 'suspended';
ALTER TYPE "AccountState" ADD VALUE IF NOT EXISTS 'anonymized';

CREATE TYPE "WorkspaceLifecycleState" AS ENUM (
  'active',
  'deletion_pending',
  'deleting',
  'deleted'
);

CREATE TYPE "LifecycleJobType" AS ENUM (
  'account_deletion',
  'workspace_deletion',
  'data_export',
  'retention'
);

CREATE TYPE "LifecycleJobStatus" AS ENUM (
  'queued',
  'processing',
  'completed',
  'failed',
  'cancelled'
);

ALTER TABLE "User"
  ADD COLUMN "suspendedAt" TIMESTAMP(3),
  ADD COLUMN "deletionRequestedAt" TIMESTAMP(3),
  ADD COLUMN "deletionScheduledAt" TIMESTAMP(3),
  ADD COLUMN "deletionCancelledAt" TIMESTAMP(3),
  ADD COLUMN "anonymizedAt" TIMESTAMP(3);

CREATE INDEX "User_accountState_deletionScheduledAt_idx"
  ON "User"("accountState", "deletionScheduledAt");

ALTER TABLE "Workspace"
  ADD COLUMN "lifecycleState" "WorkspaceLifecycleState" NOT NULL DEFAULT 'active',
  ADD COLUMN "deletionRequestedAt" TIMESTAMP(3),
  ADD COLUMN "deletionScheduledAt" TIMESTAMP(3),
  ADD COLUMN "deletionCancelledAt" TIMESTAMP(3);

CREATE INDEX "Workspace_lifecycleState_deletionScheduledAt_idx"
  ON "Workspace"("lifecycleState", "deletionScheduledAt");

ALTER TABLE "DataExportJob"
  ADD COLUMN "storageKey" TEXT,
  ADD COLUMN "encryptionIv" TEXT,
  ADD COLUMN "encryptionAuthTag" TEXT,
  ADD COLUMN "encryptionKeyVersion" INTEGER,
  ADD COLUMN "sizeBytes" BIGINT,
  ADD COLUMN "downloadTokenHash" TEXT,
  ADD COLUMN "downloadTokenExpiresAt" TIMESTAMP(3),
  ADD COLUMN "completedAt" TIMESTAMP(3);

ALTER TABLE "Message" ADD COLUMN "retentionRedactedAt" TIMESTAMP(3);
ALTER TABLE "ConversationMessage" ADD COLUMN "retentionRedactedAt" TIMESTAMP(3);
ALTER TABLE "DmMessage" ADD COLUMN "retentionRedactedAt" TIMESTAMP(3);

CREATE INDEX "DataExportJob_downloadTokenHash_downloadTokenExpiresAt_idx"
  ON "DataExportJob"("downloadTokenHash", "downloadTokenExpiresAt");

CREATE TABLE "LifecycleJob" (
  "id" UUID NOT NULL,
  "type" "LifecycleJobType" NOT NULL,
  "status" "LifecycleJobStatus" NOT NULL DEFAULT 'queued',
  "targetType" TEXT NOT NULL,
  "targetId" TEXT NOT NULL,
  "requestedById" UUID,
  "phase" TEXT NOT NULL DEFAULT 'pending',
  "cursor" TEXT,
  "processedItems" INTEGER NOT NULL DEFAULT 0,
  "totalItems" INTEGER,
  "handlerVersion" INTEGER NOT NULL DEFAULT 1,
  "runAfter" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "maxAttempts" INTEGER NOT NULL DEFAULT 10,
  "lockedAt" TIMESTAMP(3),
  "lockedBy" TEXT,
  "lastError" TEXT,
  "report" JSONB,
  "idempotencyKey" TEXT NOT NULL,
  "publicTokenHash" TEXT,
  "publicTokenExpiresAt" TIMESTAMP(3),
  "completedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "LifecycleJob_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "LifecycleJob_idempotencyKey_key"
  ON "LifecycleJob"("idempotencyKey");
CREATE INDEX "LifecycleJob_status_runAfter_idx"
  ON "LifecycleJob"("status", "runAfter");
CREATE INDEX "LifecycleJob_targetType_targetId_createdAt_idx"
  ON "LifecycleJob"("targetType", "targetId", "createdAt");
CREATE INDEX "LifecycleJob_lockedAt_idx"
  ON "LifecycleJob"("lockedAt");
CREATE INDEX "LifecycleJob_publicTokenHash_publicTokenExpiresAt_idx"
  ON "LifecycleJob"("publicTokenHash", "publicTokenExpiresAt");
ALTER TABLE "LifecycleJob"
  ADD CONSTRAINT "LifecycleJob_requestedById_fkey"
  FOREIGN KEY ("requestedById") REFERENCES "User"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "RetentionPolicy" (
  "id" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "retentionDays" INTEGER NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "protectedActionPrefixes" JSONB NOT NULL DEFAULT '[]',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "RetentionPolicy_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "FeatureFlag" (
  "id" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "owner" TEXT NOT NULL,
  "defaultValue" BOOLEAN NOT NULL DEFAULT false,
  "safeFallback" BOOLEAN NOT NULL DEFAULT false,
  "scope" TEXT NOT NULL DEFAULT 'global',
  "rules" JSONB NOT NULL DEFAULT '[]',
  "requiredCapabilities" JSONB NOT NULL DEFAULT '[]',
  "expiresAt" TIMESTAMP(3),
  "reviewAt" TIMESTAMP(3),
  "revision" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "FeatureFlag_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "FeatureFlag_expiresAt_idx" ON "FeatureFlag"("expiresAt");
CREATE INDEX "FeatureFlag_updatedAt_idx" ON "FeatureFlag"("updatedAt");

CREATE TABLE "FeatureFlagAudit" (
  "id" UUID NOT NULL,
  "flagId" TEXT NOT NULL,
  "actorId" UUID,
  "before" JSONB,
  "after" JSONB NOT NULL,
  "reason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FeatureFlagAudit_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "FeatureFlagAudit_flagId_createdAt_idx"
  ON "FeatureFlagAudit"("flagId", "createdAt");
CREATE INDEX "FeatureFlagAudit_actorId_createdAt_idx"
  ON "FeatureFlagAudit"("actorId", "createdAt");
ALTER TABLE "FeatureFlagAudit"
  ADD CONSTRAINT "FeatureFlagAudit_flagId_fkey"
  FOREIGN KEY ("flagId") REFERENCES "FeatureFlag"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FeatureFlagAudit"
  ADD CONSTRAINT "FeatureFlagAudit_actorId_fkey"
  FOREIGN KEY ("actorId") REFERENCES "User"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

INSERT INTO "FeatureFlag"
  ("id", "description", "owner", "defaultValue", "safeFallback", "scope", "rules", "requiredCapabilities", "updatedAt")
VALUES
  ('linkPreviews', 'Fetch and display external link previews', 'platform', true, false, 'global', '[]', '[]', CURRENT_TIMESTAMP),
  ('largeUploads', 'Allow uploads larger than the single-request safe threshold', 'platform', true, false, 'global', '[]', '["resumable_uploads"]', CURRENT_TIMESTAMP),
  ('resumableUploads', 'Use resumable chunked media uploads', 'platform', true, false, 'global', '[]', '["resumable_uploads"]', CURRENT_TIMESTAMP),
  ('eventStreamSync', 'Use the durable event-stream synchronization pipeline', 'platform', true, false, 'global', '[]', '["event_stream_sync"]', CURRENT_TIMESTAMP),
  ('mediaProcessing', 'Run optional media preview and metadata processors', 'platform', true, false, 'global', '[]', '[]', CURRENT_TIMESTAMP),
  ('interactiveNotifications', 'Enable notification actions that mutate server state', 'platform', true, false, 'global', '[]', '["interactive_notifications"]', CURRENT_TIMESTAMP),
  ('experimentalSearch', 'Enable experimental search behavior', 'search', false, false, 'global', '[]', '[]', CURRENT_TIMESTAMP),
  ('voiceCalls', 'Enable voice calls', 'realtime', false, false, 'global', '[]', '[]', CURRENT_TIMESTAMP),
  ('videoCalls', 'Enable video calls', 'realtime', false, false, 'global', '[]', '[]', CURRENT_TIMESTAMP),
  ('backendCompatibility', 'Permit normal client operation against this backend', 'platform', true, false, 'global', '[]', '[]', CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "RetentionPolicy"
  ("id", "description", "retentionDays", "enabled", "protectedActionPrefixes", "updatedAt")
VALUES
  ('messages', 'User-authored messages; disabled means retain until workspace policy changes', 3650, false, '[]', CURRENT_TIMESTAMP),
  ('deleted_message_tombstones', 'Deleted message tombstones and revision context', 30, true, '[]', CURRENT_TIMESTAMP),
  ('files', 'Unreferenced files after their deletion grace period', 7, true, '[]', CURRENT_TIMESTAMP),
  ('temporary_media', 'Upload chunks, quarantined files, and temporary media', 1, true, '[]', CURRENT_TIMESTAMP),
  ('audit_logs', 'Workspace and security audit records', 365, true, '["workspace.ownership_", "account.deleted", "workspace.deleted"]', CURRENT_TIMESTAMP),
  ('operational_logs', 'External structured application logs', 30, true, '[]', CURRENT_TIMESTAMP),
  ('reports', 'Resolved or dismissed abuse reports', 365, true, '[]', CURRENT_TIMESTAMP),
  ('invitations', 'Expired or revoked invitations', 30, true, '[]', CURRENT_TIMESTAMP),
  ('session_history', 'Revoked and expired session records', 90, true, '[]', CURRENT_TIMESTAMP),
  ('account_exports', 'Encrypted account export artifacts', 1, true, '[]', CURRENT_TIMESTAMP),
  ('backups', 'Tiered backup retention configured by deployment settings', 0, true, '[]', CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;
