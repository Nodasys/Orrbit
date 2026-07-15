-- CreateEnum
CREATE TYPE "InstallationState" AS ENUM (
  'not_started',
  'language_selection',
  'administrator_creation',
  'instance_configuration',
  'storage_configuration',
  'network_configuration',
  'startup_configuration',
  'backup_configuration',
  'review',
  'installation_validation',
  'completed',
  'failed'
);

-- AlterTable
ALTER TABLE "User" ADD COLUMN "isInstanceOwner" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "Installation" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "state" "InstallationState" NOT NULL DEFAULT 'not_started',
    "completedSteps" JSONB NOT NULL DEFAULT '[]',
    "selectedLanguage" TEXT,
    "administratorUserId" UUID,
    "instanceConfig" JSONB,
    "storageConfig" JSONB,
    "networkConfig" JSONB,
    "startupConfig" JSONB,
    "backupConfig" JSONB,
    "validationProgress" JSONB,
    "failureStage" TEXT,
    "diagnosticReference" TEXT,
    "installedVersion" TEXT,
    "lockToken" TEXT,
    "lockExpiresAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Installation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InstallationSession" (
    "id" UUID NOT NULL,
    "installationId" TEXT NOT NULL DEFAULT 'default',
    "userId" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InstallationSession_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Installation_administratorUserId_key" ON "Installation"("administratorUserId");

-- CreateIndex
CREATE UNIQUE INDEX "InstallationSession_tokenHash_key" ON "InstallationSession"("tokenHash");

-- CreateIndex
CREATE INDEX "InstallationSession_userId_expiresAt_idx" ON "InstallationSession"("userId", "expiresAt");

-- CreateIndex
CREATE INDEX "InstallationSession_expiresAt_idx" ON "InstallationSession"("expiresAt");

-- AddForeignKey
ALTER TABLE "Installation" ADD CONSTRAINT "Installation_administratorUserId_fkey" FOREIGN KEY ("administratorUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InstallationSession" ADD CONSTRAINT "InstallationSession_installationId_fkey" FOREIGN KEY ("installationId") REFERENCES "Installation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InstallationSession" ADD CONSTRAINT "InstallationSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Seed default installation row
INSERT INTO "Installation" ("id", "updatedAt")
VALUES ('default', CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;

-- Existing deployments with users are already configured
UPDATE "Installation"
SET
  "state" = 'completed',
  "completedAt" = CURRENT_TIMESTAMP,
  "updatedAt" = CURRENT_TIMESTAMP
WHERE (SELECT COUNT(*) FROM "User") > 0;

UPDATE "User"
SET "isInstanceOwner" = true
WHERE "id" IN (
  SELECT "ownerId" FROM "Workspace" WHERE "deletedAt" IS NULL ORDER BY "createdAt" ASC LIMIT 1
)
AND (SELECT COUNT(*) FROM "User" WHERE "isInstanceOwner" = true) = 0;
