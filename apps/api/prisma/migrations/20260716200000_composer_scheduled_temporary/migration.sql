-- Composition block: scheduled messages, temporary/view-once, channel drafts

ALTER TABLE "MediaUploadSession" ADD COLUMN "isVoiceMessage" BOOLEAN NOT NULL DEFAULT false;

CREATE TYPE "ScheduledMessageStatus" AS ENUM ('scheduled', 'preparing', 'sending', 'sent', 'cancelled', 'failed', 'expired');
CREATE TYPE "TemporaryPolicyKind" AS ENUM ('view_once', 'expire_after_duration', 'expire_after_first_view');
CREATE TYPE "TemporaryMessageState" AS ENUM ('active', 'opened', 'partially_viewed', 'expired', 'pending_deletion', 'deleted');

CREATE TABLE "ScheduledMessage" (
    "id" UUID NOT NULL,
    "authorId" UUID NOT NULL,
    "channelId" UUID,
    "dmConversationId" UUID,
    "content" TEXT NOT NULL DEFAULT '',
    "parentId" UUID,
    "replyToMessageId" UUID,
    "quotedMessageIds" JSONB NOT NULL DEFAULT '[]',
    "mentionedUserIds" JSONB NOT NULL DEFAULT '[]',
    "mentionedChannelIds" JSONB NOT NULL DEFAULT '[]',
    "attachmentSpoilers" JSONB NOT NULL DEFAULT '[]',
    "captions" JSONB NOT NULL DEFAULT '[]',
    "clientMessageId" TEXT,
    "temporaryKind" "TemporaryPolicyKind",
    "temporaryDurationSec" INTEGER,
    "timezone" TEXT,
    "scheduledFor" TIMESTAMP(3) NOT NULL,
    "status" "ScheduledMessageStatus" NOT NULL DEFAULT 'scheduled',
    "failureReason" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 5,
    "idempotencyKey" TEXT NOT NULL,
    "deliveredMessageId" UUID,
    "deliveredDmMessageId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "cancelledAt" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),

    CONSTRAINT "ScheduledMessage_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ScheduledMessageAttachment" (
    "id" UUID NOT NULL,
    "scheduledMessageId" UUID NOT NULL,
    "mediaAttachmentId" UUID NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "caption" VARCHAR(500),
    "isSpoiler" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ScheduledMessageAttachment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "TemporaryMessagePolicy" (
    "id" UUID NOT NULL,
    "authorId" UUID NOT NULL,
    "channelMessageId" UUID,
    "dmMessageId" UUID,
    "kind" "TemporaryPolicyKind" NOT NULL,
    "durationSec" INTEGER,
    "timerStartsOn" TEXT NOT NULL DEFAULT 'send',
    "state" "TemporaryMessageState" NOT NULL DEFAULT 'active',
    "expiresAt" TIMESTAMP(3),
    "firstViewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TemporaryMessagePolicy_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "TemporaryMessageView" (
    "id" UUID NOT NULL,
    "policyId" UUID NOT NULL,
    "viewerId" UUID NOT NULL,
    "viewedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sessionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TemporaryMessageView_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ChannelDraft" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "channelId" UUID NOT NULL,
    "draftKey" VARCHAR(64) NOT NULL DEFAULT 'main',
    "content" TEXT NOT NULL DEFAULT '',
    "replyToMessageId" UUID,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChannelDraft_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ScheduledMessage_idempotencyKey_key" ON "ScheduledMessage"("idempotencyKey");
CREATE UNIQUE INDEX "ScheduledMessage_deliveredMessageId_key" ON "ScheduledMessage"("deliveredMessageId");
CREATE UNIQUE INDEX "ScheduledMessage_deliveredDmMessageId_key" ON "ScheduledMessage"("deliveredDmMessageId");
CREATE INDEX "ScheduledMessage_status_scheduledFor_idx" ON "ScheduledMessage"("status", "scheduledFor");
CREATE INDEX "ScheduledMessage_authorId_status_scheduledFor_idx" ON "ScheduledMessage"("authorId", "status", "scheduledFor");
CREATE INDEX "ScheduledMessage_channelId_idx" ON "ScheduledMessage"("channelId");
CREATE INDEX "ScheduledMessage_dmConversationId_idx" ON "ScheduledMessage"("dmConversationId");

CREATE UNIQUE INDEX "ScheduledMessageAttachment_scheduledMessageId_mediaAttachmentId_key" ON "ScheduledMessageAttachment"("scheduledMessageId", "mediaAttachmentId");
CREATE INDEX "ScheduledMessageAttachment_scheduledMessageId_sortOrder_idx" ON "ScheduledMessageAttachment"("scheduledMessageId", "sortOrder");
CREATE INDEX "ScheduledMessageAttachment_mediaAttachmentId_idx" ON "ScheduledMessageAttachment"("mediaAttachmentId");

CREATE UNIQUE INDEX "TemporaryMessagePolicy_channelMessageId_key" ON "TemporaryMessagePolicy"("channelMessageId");
CREATE UNIQUE INDEX "TemporaryMessagePolicy_dmMessageId_key" ON "TemporaryMessagePolicy"("dmMessageId");
CREATE INDEX "TemporaryMessagePolicy_state_expiresAt_idx" ON "TemporaryMessagePolicy"("state", "expiresAt");
CREATE INDEX "TemporaryMessagePolicy_authorId_createdAt_idx" ON "TemporaryMessagePolicy"("authorId", "createdAt");

CREATE UNIQUE INDEX "TemporaryMessageView_policyId_viewerId_key" ON "TemporaryMessageView"("policyId", "viewerId");
CREATE INDEX "TemporaryMessageView_viewerId_idx" ON "TemporaryMessageView"("viewerId");
CREATE INDEX "TemporaryMessageView_policyId_viewedAt_idx" ON "TemporaryMessageView"("policyId", "viewedAt");

CREATE UNIQUE INDEX "ChannelDraft_userId_channelId_draftKey_key" ON "ChannelDraft"("userId", "channelId", "draftKey");
CREATE INDEX "ChannelDraft_userId_updatedAt_idx" ON "ChannelDraft"("userId", "updatedAt");
CREATE INDEX "ChannelDraft_channelId_idx" ON "ChannelDraft"("channelId");

ALTER TABLE "ScheduledMessage" ADD CONSTRAINT "ScheduledMessage_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ScheduledMessage" ADD CONSTRAINT "ScheduledMessage_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "Channel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ScheduledMessage" ADD CONSTRAINT "ScheduledMessage_dmConversationId_fkey" FOREIGN KEY ("dmConversationId") REFERENCES "DmConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ScheduledMessage" ADD CONSTRAINT "ScheduledMessage_deliveredMessageId_fkey" FOREIGN KEY ("deliveredMessageId") REFERENCES "Message"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ScheduledMessage" ADD CONSTRAINT "ScheduledMessage_deliveredDmMessageId_fkey" FOREIGN KEY ("deliveredDmMessageId") REFERENCES "DmMessage"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ScheduledMessageAttachment" ADD CONSTRAINT "ScheduledMessageAttachment_scheduledMessageId_fkey" FOREIGN KEY ("scheduledMessageId") REFERENCES "ScheduledMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ScheduledMessageAttachment" ADD CONSTRAINT "ScheduledMessageAttachment_mediaAttachmentId_fkey" FOREIGN KEY ("mediaAttachmentId") REFERENCES "MediaAttachment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "TemporaryMessagePolicy" ADD CONSTRAINT "TemporaryMessagePolicy_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TemporaryMessagePolicy" ADD CONSTRAINT "TemporaryMessagePolicy_channelMessageId_fkey" FOREIGN KEY ("channelMessageId") REFERENCES "Message"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TemporaryMessagePolicy" ADD CONSTRAINT "TemporaryMessagePolicy_dmMessageId_fkey" FOREIGN KEY ("dmMessageId") REFERENCES "DmMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "TemporaryMessageView" ADD CONSTRAINT "TemporaryMessageView_policyId_fkey" FOREIGN KEY ("policyId") REFERENCES "TemporaryMessagePolicy"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TemporaryMessageView" ADD CONSTRAINT "TemporaryMessageView_viewerId_fkey" FOREIGN KEY ("viewerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ChannelDraft" ADD CONSTRAINT "ChannelDraft_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ChannelDraft" ADD CONSTRAINT "ChannelDraft_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "Channel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
