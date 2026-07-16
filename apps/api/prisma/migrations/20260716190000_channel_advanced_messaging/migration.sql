-- AlterTable
ALTER TABLE "Message" ADD COLUMN IF NOT EXISTS "forwardedFromMessageId" UUID;
ALTER TABLE "Message" ADD COLUMN IF NOT EXISTS "forwardAttribution" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE IF NOT EXISTS "MessageRevision" (
    "id" UUID NOT NULL,
    "messageId" UUID NOT NULL,
    "revisionNumber" INTEGER NOT NULL,
    "editorId" UUID NOT NULL,
    "encryptedContent" TEXT NOT NULL,
    "contentIv" TEXT NOT NULL,
    "contentAuthTag" TEXT NOT NULL,
    "encryptionKeyVersion" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MessageRevision_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "MessageQuotation" (
    "id" UUID NOT NULL,
    "messageId" UUID NOT NULL,
    "quotedMessageId" UUID NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "snapshotExcerpt" VARCHAR(500) NOT NULL,
    "snapshotAuthorId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MessageQuotation_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "ChannelPinnedMessage" (
    "id" UUID NOT NULL,
    "channelId" UUID NOT NULL,
    "messageId" UUID NOT NULL,
    "pinnedById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ChannelPinnedMessage_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "ChannelSavedMessage" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "messageId" UUID NOT NULL,
    "note" VARCHAR(2000),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ChannelSavedMessage_pkey" PRIMARY KEY ("id")
);

-- Indexes / uniques
CREATE UNIQUE INDEX IF NOT EXISTS "MessageRevision_messageId_revisionNumber_key" ON "MessageRevision"("messageId", "revisionNumber");
CREATE INDEX IF NOT EXISTS "MessageRevision_messageId_createdAt_idx" ON "MessageRevision"("messageId", "createdAt");
CREATE INDEX IF NOT EXISTS "MessageRevision_editorId_idx" ON "MessageRevision"("editorId");

CREATE UNIQUE INDEX IF NOT EXISTS "MessageQuotation_messageId_quotedMessageId_key" ON "MessageQuotation"("messageId", "quotedMessageId");
CREATE INDEX IF NOT EXISTS "MessageQuotation_messageId_sortOrder_idx" ON "MessageQuotation"("messageId", "sortOrder");
CREATE INDEX IF NOT EXISTS "MessageQuotation_quotedMessageId_idx" ON "MessageQuotation"("quotedMessageId");

CREATE UNIQUE INDEX IF NOT EXISTS "ChannelPinnedMessage_channelId_messageId_key" ON "ChannelPinnedMessage"("channelId", "messageId");
CREATE INDEX IF NOT EXISTS "ChannelPinnedMessage_channelId_createdAt_idx" ON "ChannelPinnedMessage"("channelId", "createdAt");
CREATE INDEX IF NOT EXISTS "ChannelPinnedMessage_messageId_idx" ON "ChannelPinnedMessage"("messageId");

CREATE UNIQUE INDEX IF NOT EXISTS "ChannelSavedMessage_userId_messageId_key" ON "ChannelSavedMessage"("userId", "messageId");
CREATE INDEX IF NOT EXISTS "ChannelSavedMessage_userId_createdAt_idx" ON "ChannelSavedMessage"("userId", "createdAt");
CREATE INDEX IF NOT EXISTS "ChannelSavedMessage_messageId_idx" ON "ChannelSavedMessage"("messageId");

CREATE INDEX IF NOT EXISTS "Message_forwardedFromMessageId_idx" ON "Message"("forwardedFromMessageId");

-- FKs (idempotent via DO blocks)
DO $$ BEGIN
  ALTER TABLE "Message" ADD CONSTRAINT "Message_forwardedFromMessageId_fkey"
    FOREIGN KEY ("forwardedFromMessageId") REFERENCES "Message"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "MessageRevision" ADD CONSTRAINT "MessageRevision_messageId_fkey"
    FOREIGN KEY ("messageId") REFERENCES "Message"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "MessageRevision" ADD CONSTRAINT "MessageRevision_editorId_fkey"
    FOREIGN KEY ("editorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "MessageQuotation" ADD CONSTRAINT "MessageQuotation_messageId_fkey"
    FOREIGN KEY ("messageId") REFERENCES "Message"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "MessageQuotation" ADD CONSTRAINT "MessageQuotation_quotedMessageId_fkey"
    FOREIGN KEY ("quotedMessageId") REFERENCES "Message"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "MessageQuotation" ADD CONSTRAINT "MessageQuotation_snapshotAuthorId_fkey"
    FOREIGN KEY ("snapshotAuthorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "ChannelPinnedMessage" ADD CONSTRAINT "ChannelPinnedMessage_channelId_fkey"
    FOREIGN KEY ("channelId") REFERENCES "Channel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "ChannelPinnedMessage" ADD CONSTRAINT "ChannelPinnedMessage_messageId_fkey"
    FOREIGN KEY ("messageId") REFERENCES "Message"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "ChannelPinnedMessage" ADD CONSTRAINT "ChannelPinnedMessage_pinnedById_fkey"
    FOREIGN KEY ("pinnedById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "ChannelSavedMessage" ADD CONSTRAINT "ChannelSavedMessage_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "ChannelSavedMessage" ADD CONSTRAINT "ChannelSavedMessage_messageId_fkey"
    FOREIGN KEY ("messageId") REFERENCES "Message"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
