-- CreateEnum
CREATE TYPE "UpdateHistoryStatus" AS ENUM ('completed', 'failed', 'rollback_completed', 'rollback_failed', 'cancelled');

-- CreateTable
CREATE TABLE "UpdateHistoryEntry" (
    "id" UUID NOT NULL,
    "previousVersion" TEXT NOT NULL,
    "targetVersion" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "status" "UpdateHistoryStatus" NOT NULL,
    "initiatedByUserId" UUID,
    "backupId" TEXT,
    "failureStage" TEXT,
    "rollbackStatus" TEXT NOT NULL DEFAULT 'none',
    "diagnosticReference" TEXT,
    "releaseNotes" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UpdateHistoryEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UpdateSettings" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "automaticChecksEnabled" BOOLEAN NOT NULL DEFAULT true,
    "checkIntervalHours" INTEGER NOT NULL DEFAULT 24,
    "channel" TEXT NOT NULL DEFAULT 'stable',
    "manifestSource" TEXT NOT NULL DEFAULT 'local',
    "automaticRollbackEnabled" BOOLEAN NOT NULL DEFAULT true,
    "downloadTimeoutSeconds" INTEGER NOT NULL DEFAULT 900,
    "validationTimeoutSeconds" INTEGER NOT NULL DEFAULT 300,
    "lastCheckedAt" TIMESTAMP(3),
    "lastAvailableVersion" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UpdateSettings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "UpdateHistoryEntry_startedAt_idx" ON "UpdateHistoryEntry"("startedAt");

-- CreateIndex
CREATE INDEX "UpdateHistoryEntry_status_startedAt_idx" ON "UpdateHistoryEntry"("status", "startedAt");

-- CreateIndex
CREATE INDEX "UpdateHistoryEntry_initiatedByUserId_startedAt_idx" ON "UpdateHistoryEntry"("initiatedByUserId", "startedAt");

-- AddForeignKey
ALTER TABLE "UpdateHistoryEntry" ADD CONSTRAINT "UpdateHistoryEntry_initiatedByUserId_fkey" FOREIGN KEY ("initiatedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Seed default update settings row
INSERT INTO "UpdateSettings" ("id", "updatedAt")
VALUES ('default', CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;
