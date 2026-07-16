-- DM advanced messaging: revisions, quotations, threads, forward, spoilers

-- AlterTable DmMessage
ALTER TABLE "DmMessage" ADD COLUMN IF NOT EXISTS "parentId" UUID;
ALTER TABLE "DmMessage" ADD COLUMN IF NOT EXISTS "threadReplyCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "DmMessage" ADD COLUMN IF NOT EXISTS "lastThreadReplyAt" TIMESTAMP(3);
ALTER TABLE "DmMessage" ADD COLUMN IF NOT EXISTS "forwardedFromMessageId" UUID;
ALTER TABLE "DmMessage" ADD COLUMN IF NOT EXISTS "forwardAttribution" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable MediaMessageLink / MediaUploadSession
ALTER TABLE "MediaMessageLink" ADD COLUMN IF NOT EXISTS "isSpoiler" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "MediaUploadSession" ADD COLUMN IF NOT EXISTS "spoiler" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable DmMessageRevision
CREATE TABLE IF NOT EXISTS "DmMessageRevision" (
    "id" UUID NOT NULL,
    "messageId" UUID NOT NULL,
    "revisionNumber" INTEGER NOT NULL,
    "editorId" UUID NOT NULL,
    "encryptedContent" TEXT NOT NULL,
    "contentIv" TEXT NOT NULL,
    "contentAuthTag" TEXT NOT NULL,
    "encryptionKeyVersion" INTEGER NOT NULL DEFAULT 1,
    "searchTextPrevious" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DmMessageRevision_pkey" PRIMARY KEY ("id")
);

-- CreateTable DmMessageQuotation
CREATE TABLE IF NOT EXISTS "DmMessageQuotation" (
    "id" UUID NOT NULL,
    "messageId" UUID NOT NULL,
    "quotedMessageId" UUID NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "snapshotExcerpt" VARCHAR(500) NOT NULL,
    "snapshotAuthorId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DmMessageQuotation_pkey" PRIMARY KEY ("id")
);

-- CreateTable DmThreadFollower
CREATE TABLE IF NOT EXISTS "DmThreadFollower" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "rootMessageId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "mutedAt" TIMESTAMP(3),
    CONSTRAINT "DmThreadFollower_pkey" PRIMARY KEY ("id")
);

-- Indexes / uniques
CREATE UNIQUE INDEX IF NOT EXISTS "DmMessageRevision_messageId_revisionNumber_key" ON "DmMessageRevision"("messageId", "revisionNumber");
CREATE INDEX IF NOT EXISTS "DmMessageRevision_messageId_createdAt_idx" ON "DmMessageRevision"("messageId", "createdAt");
CREATE INDEX IF NOT EXISTS "DmMessageRevision_editorId_idx" ON "DmMessageRevision"("editorId");

CREATE UNIQUE INDEX IF NOT EXISTS "DmMessageQuotation_messageId_quotedMessageId_key" ON "DmMessageQuotation"("messageId", "quotedMessageId");
CREATE INDEX IF NOT EXISTS "DmMessageQuotation_messageId_sortOrder_idx" ON "DmMessageQuotation"("messageId", "sortOrder");
CREATE INDEX IF NOT EXISTS "DmMessageQuotation_quotedMessageId_idx" ON "DmMessageQuotation"("quotedMessageId");

CREATE UNIQUE INDEX IF NOT EXISTS "DmThreadFollower_userId_rootMessageId_key" ON "DmThreadFollower"("userId", "rootMessageId");
CREATE INDEX IF NOT EXISTS "DmThreadFollower_rootMessageId_idx" ON "DmThreadFollower"("rootMessageId");

CREATE INDEX IF NOT EXISTS "DmMessage_conversationId_parentId_createdAt_idx" ON "DmMessage"("conversationId", "parentId", "createdAt");
CREATE INDEX IF NOT EXISTS "DmMessage_parentId_idx" ON "DmMessage"("parentId");
CREATE INDEX IF NOT EXISTS "DmMessage_forwardedFromMessageId_idx" ON "DmMessage"("forwardedFromMessageId");

-- Foreign keys (idempotent-ish: ignore if already present)
DO $$ BEGIN
  ALTER TABLE "DmMessage" ADD CONSTRAINT "DmMessage_parentId_fkey"
    FOREIGN KEY ("parentId") REFERENCES "DmMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "DmMessage" ADD CONSTRAINT "DmMessage_forwardedFromMessageId_fkey"
    FOREIGN KEY ("forwardedFromMessageId") REFERENCES "DmMessage"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "DmMessageRevision" ADD CONSTRAINT "DmMessageRevision_messageId_fkey"
    FOREIGN KEY ("messageId") REFERENCES "DmMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "DmMessageRevision" ADD CONSTRAINT "DmMessageRevision_editorId_fkey"
    FOREIGN KEY ("editorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "DmMessageQuotation" ADD CONSTRAINT "DmMessageQuotation_messageId_fkey"
    FOREIGN KEY ("messageId") REFERENCES "DmMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "DmMessageQuotation" ADD CONSTRAINT "DmMessageQuotation_quotedMessageId_fkey"
    FOREIGN KEY ("quotedMessageId") REFERENCES "DmMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "DmMessageQuotation" ADD CONSTRAINT "DmMessageQuotation_snapshotAuthorId_fkey"
    FOREIGN KEY ("snapshotAuthorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "DmThreadFollower" ADD CONSTRAINT "DmThreadFollower_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "DmThreadFollower" ADD CONSTRAINT "DmThreadFollower_rootMessageId_fkey"
    FOREIGN KEY ("rootMessageId") REFERENCES "DmMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
