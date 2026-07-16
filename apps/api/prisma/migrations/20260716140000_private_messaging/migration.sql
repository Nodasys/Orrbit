-- Private messaging (Dm*) domain

CREATE TYPE "DmConversationType" AS ENUM ('DIRECT', 'GROUP');
CREATE TYPE "DmMemberRole" AS ENUM ('OWNER', 'MEMBER');
CREATE TYPE "DmHistoryVisibility" AS ENUM ('FROM_JOIN', 'ALL');
CREATE TYPE "DmMessageType" AS ENUM ('text', 'system');
CREATE TYPE "DmSystemKind" AS ENUM ('user_joined', 'user_left', 'user_added', 'user_removed', 'group_renamed', 'ownership_transferred');
CREATE TYPE "DmRequestStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED', 'BLOCKED');
CREATE TYPE "ContactStatus" AS ENUM ('pending', 'accepted', 'declined');
CREATE TYPE "DmNotificationMode" AS ENUM ('default', 'all', 'muted', 'no_sound', 'hide_preview', 'priority');
CREATE TYPE "DmReportReason" AS ENUM ('spam', 'harassment', 'impersonation', 'scam', 'illegal', 'other');
CREATE TYPE "DmReportDestination" AS ENUM ('local_instance');

CREATE TABLE "DmConversation" (
    "id" UUID NOT NULL,
    "type" "DmConversationType" NOT NULL,
    "participantKey" TEXT,
    "name" TEXT,
    "iconUrl" TEXT,
    "ownerId" UUID,
    "historyVisibility" "DmHistoryVisibility" NOT NULL DEFAULT 'FROM_JOIN',
    "lastMessageAt" TIMESTAMP(3),
    "lastMessageId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "DmConversation_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DmMember" (
    "id" UUID NOT NULL,
    "conversationId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "role" "DmMemberRole" NOT NULL DEFAULT 'MEMBER',
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leftAt" TIMESTAMP(3),
    "historyCutoffAt" TIMESTAMP(3),
    "archivedAt" TIMESTAMP(3),
    "pinnedAt" TIMESTAMP(3),
    "pinOrder" INTEGER,
    "mutedUntil" TIMESTAMP(3),
    "muteBadge" BOOLEAN NOT NULL DEFAULT true,
    "notificationMode" "DmNotificationMode" NOT NULL DEFAULT 'default',
    "lastReadMessageId" UUID,
    "lastReadAt" TIMESTAMP(3),
    "unreadCount" INTEGER NOT NULL DEFAULT 0,
    "importantUnreadCount" INTEGER NOT NULL DEFAULT 0,
    "acceptedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "DmMember_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DmMessage" (
    "id" UUID NOT NULL,
    "conversationId" UUID NOT NULL,
    "senderId" UUID NOT NULL,
    "type" "DmMessageType" NOT NULL DEFAULT 'text',
    "systemKind" "DmSystemKind",
    "encryptedContent" TEXT NOT NULL,
    "contentIv" TEXT NOT NULL,
    "contentAuthTag" TEXT NOT NULL,
    "encryptionKeyVersion" INTEGER NOT NULL DEFAULT 1,
    "searchText" TEXT,
    "replyToMessageId" UUID,
    "editedAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),
    "deletedForEveryone" BOOLEAN NOT NULL DEFAULT false,
    "clientMessageId" TEXT,
    "sequence" BIGINT NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "DmMessage_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DmMessageHide" (
    "id" UUID NOT NULL,
    "messageId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DmMessageHide_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DmMessageReaction" (
    "id" UUID NOT NULL,
    "messageId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "emoji" TEXT NOT NULL,
    "emojiUnified" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DmMessageReaction_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DmMessageRequest" (
    "id" UUID NOT NULL,
    "conversationId" UUID NOT NULL,
    "fromUserId" UUID NOT NULL,
    "toUserId" UUID NOT NULL,
    "status" "DmRequestStatus" NOT NULL DEFAULT 'PENDING',
    "cooldownUntil" TIMESTAMP(3),
    "acceptedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "DmMessageRequest_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ContactRelationship" (
    "id" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "peerId" UUID NOT NULL,
    "status" "ContactStatus" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "acceptedAt" TIMESTAMP(3),
    CONSTRAINT "ContactRelationship_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "UserBlock" (
    "id" UUID NOT NULL,
    "blockerId" UUID NOT NULL,
    "blockedId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "UserBlock_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DmDraft" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "conversationId" UUID NOT NULL,
    "content" TEXT NOT NULL,
    "replyToMessageId" UUID,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DmDraft_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DmDelivery" (
    "id" UUID NOT NULL,
    "messageId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "deliveredAt" TIMESTAMP(3),
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "DmDelivery_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DmPinnedMessage" (
    "id" UUID NOT NULL,
    "conversationId" UUID NOT NULL,
    "messageId" UUID NOT NULL,
    "pinnedById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DmPinnedMessage_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DmSavedMessage" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "messageId" UUID NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DmSavedMessage_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "UserNickname" (
    "id" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "targetId" UUID NOT NULL,
    "nickname" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "UserNickname_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "UserPrivateNote" (
    "id" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "targetId" UUID NOT NULL,
    "note" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "UserPrivateNote_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DmReport" (
    "id" UUID NOT NULL,
    "reporterId" UUID NOT NULL,
    "targetUserId" UUID,
    "conversationId" UUID,
    "messageId" UUID,
    "reason" "DmReportReason" NOT NULL,
    "destination" "DmReportDestination" NOT NULL DEFAULT 'local_instance',
    "comment" VARCHAR(1000),
    "contextMessageIds" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DmReport_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "DmConversation_participantKey_key" ON "DmConversation"("participantKey");
CREATE INDEX "DmConversation_type_lastMessageAt_idx" ON "DmConversation"("type", "lastMessageAt");
CREATE INDEX "DmConversation_ownerId_idx" ON "DmConversation"("ownerId");

CREATE UNIQUE INDEX "DmMember_conversationId_userId_key" ON "DmMember"("conversationId", "userId");
CREATE INDEX "DmMember_userId_archivedAt_lastReadAt_idx" ON "DmMember"("userId", "archivedAt", "lastReadAt");
CREATE INDEX "DmMember_userId_pinnedAt_idx" ON "DmMember"("userId", "pinnedAt");
CREATE INDEX "DmMember_userId_unreadCount_idx" ON "DmMember"("userId", "unreadCount");
CREATE INDEX "DmMember_userId_importantUnreadCount_idx" ON "DmMember"("userId", "importantUnreadCount");
CREATE INDEX "DmMember_conversationId_leftAt_idx" ON "DmMember"("conversationId", "leftAt");

CREATE UNIQUE INDEX "DmMessage_senderId_conversationId_clientMessageId_key" ON "DmMessage"("senderId", "conversationId", "clientMessageId");
CREATE INDEX "DmMessage_conversationId_sequence_idx" ON "DmMessage"("conversationId", "sequence");
CREATE INDEX "DmMessage_conversationId_createdAt_idx" ON "DmMessage"("conversationId", "createdAt");
CREATE INDEX "DmMessage_senderId_createdAt_idx" ON "DmMessage"("senderId", "createdAt");
CREATE INDEX "DmMessage_replyToMessageId_idx" ON "DmMessage"("replyToMessageId");

CREATE UNIQUE INDEX "DmMessageHide_messageId_userId_key" ON "DmMessageHide"("messageId", "userId");
CREATE INDEX "DmMessageHide_userId_idx" ON "DmMessageHide"("userId");

CREATE UNIQUE INDEX "DmMessageReaction_messageId_userId_emojiUnified_key" ON "DmMessageReaction"("messageId", "userId", "emojiUnified");
CREATE INDEX "DmMessageReaction_messageId_idx" ON "DmMessageReaction"("messageId");

CREATE INDEX "DmMessageRequest_toUserId_status_createdAt_idx" ON "DmMessageRequest"("toUserId", "status", "createdAt");
CREATE INDEX "DmMessageRequest_fromUserId_status_idx" ON "DmMessageRequest"("fromUserId", "status");
CREATE INDEX "DmMessageRequest_conversationId_idx" ON "DmMessageRequest"("conversationId");
CREATE UNIQUE INDEX "DmMessageRequest_fromUserId_toUserId_conversationId_key" ON "DmMessageRequest"("fromUserId", "toUserId", "conversationId");

CREATE UNIQUE INDEX "ContactRelationship_ownerId_peerId_key" ON "ContactRelationship"("ownerId", "peerId");
CREATE INDEX "ContactRelationship_peerId_status_idx" ON "ContactRelationship"("peerId", "status");
CREATE INDEX "ContactRelationship_ownerId_status_idx" ON "ContactRelationship"("ownerId", "status");

CREATE UNIQUE INDEX "UserBlock_blockerId_blockedId_key" ON "UserBlock"("blockerId", "blockedId");
CREATE INDEX "UserBlock_blockedId_idx" ON "UserBlock"("blockedId");

CREATE UNIQUE INDEX "DmDraft_userId_conversationId_key" ON "DmDraft"("userId", "conversationId");
CREATE INDEX "DmDraft_userId_updatedAt_idx" ON "DmDraft"("userId", "updatedAt");

CREATE UNIQUE INDEX "DmDelivery_messageId_userId_key" ON "DmDelivery"("messageId", "userId");
CREATE INDEX "DmDelivery_userId_readAt_idx" ON "DmDelivery"("userId", "readAt");

CREATE UNIQUE INDEX "DmPinnedMessage_conversationId_messageId_key" ON "DmPinnedMessage"("conversationId", "messageId");
CREATE INDEX "DmPinnedMessage_conversationId_createdAt_idx" ON "DmPinnedMessage"("conversationId", "createdAt");

CREATE UNIQUE INDEX "DmSavedMessage_userId_messageId_key" ON "DmSavedMessage"("userId", "messageId");
CREATE INDEX "DmSavedMessage_userId_createdAt_idx" ON "DmSavedMessage"("userId", "createdAt");

CREATE UNIQUE INDEX "UserNickname_ownerId_targetId_key" ON "UserNickname"("ownerId", "targetId");
CREATE INDEX "UserNickname_ownerId_idx" ON "UserNickname"("ownerId");

CREATE UNIQUE INDEX "UserPrivateNote_ownerId_targetId_key" ON "UserPrivateNote"("ownerId", "targetId");
CREATE INDEX "UserPrivateNote_ownerId_idx" ON "UserPrivateNote"("ownerId");

CREATE INDEX "DmReport_reporterId_createdAt_idx" ON "DmReport"("reporterId", "createdAt");
CREATE INDEX "DmReport_targetUserId_createdAt_idx" ON "DmReport"("targetUserId", "createdAt");
CREATE INDEX "DmReport_conversationId_idx" ON "DmReport"("conversationId");

ALTER TABLE "DmConversation" ADD CONSTRAINT "DmConversation_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "DmMember" ADD CONSTRAINT "DmMember_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "DmConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DmMember" ADD CONSTRAINT "DmMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DmMessage" ADD CONSTRAINT "DmMessage_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "DmConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DmMessage" ADD CONSTRAINT "DmMessage_senderId_fkey" FOREIGN KEY ("senderId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "DmMessage" ADD CONSTRAINT "DmMessage_replyToMessageId_fkey" FOREIGN KEY ("replyToMessageId") REFERENCES "DmMessage"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "DmMessageHide" ADD CONSTRAINT "DmMessageHide_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "DmMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DmMessageHide" ADD CONSTRAINT "DmMessageHide_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DmMessageReaction" ADD CONSTRAINT "DmMessageReaction_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "DmMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DmMessageReaction" ADD CONSTRAINT "DmMessageReaction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DmMessageRequest" ADD CONSTRAINT "DmMessageRequest_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "DmConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DmMessageRequest" ADD CONSTRAINT "DmMessageRequest_fromUserId_fkey" FOREIGN KEY ("fromUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DmMessageRequest" ADD CONSTRAINT "DmMessageRequest_toUserId_fkey" FOREIGN KEY ("toUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ContactRelationship" ADD CONSTRAINT "ContactRelationship_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ContactRelationship" ADD CONSTRAINT "ContactRelationship_peerId_fkey" FOREIGN KEY ("peerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "UserBlock" ADD CONSTRAINT "UserBlock_blockerId_fkey" FOREIGN KEY ("blockerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "UserBlock" ADD CONSTRAINT "UserBlock_blockedId_fkey" FOREIGN KEY ("blockedId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DmDraft" ADD CONSTRAINT "DmDraft_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DmDraft" ADD CONSTRAINT "DmDraft_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "DmConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DmDelivery" ADD CONSTRAINT "DmDelivery_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "DmMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DmDelivery" ADD CONSTRAINT "DmDelivery_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DmPinnedMessage" ADD CONSTRAINT "DmPinnedMessage_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "DmConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DmPinnedMessage" ADD CONSTRAINT "DmPinnedMessage_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "DmMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DmPinnedMessage" ADD CONSTRAINT "DmPinnedMessage_pinnedById_fkey" FOREIGN KEY ("pinnedById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DmSavedMessage" ADD CONSTRAINT "DmSavedMessage_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DmSavedMessage" ADD CONSTRAINT "DmSavedMessage_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "DmMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "UserNickname" ADD CONSTRAINT "UserNickname_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "UserNickname" ADD CONSTRAINT "UserNickname_targetId_fkey" FOREIGN KEY ("targetId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "UserPrivateNote" ADD CONSTRAINT "UserPrivateNote_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "UserPrivateNote" ADD CONSTRAINT "UserPrivateNote_targetId_fkey" FOREIGN KEY ("targetId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DmReport" ADD CONSTRAINT "DmReport_reporterId_fkey" FOREIGN KEY ("reporterId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DmReport" ADD CONSTRAINT "DmReport_targetUserId_fkey" FOREIGN KEY ("targetUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "DmReport" ADD CONSTRAINT "DmReport_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "DmConversation"("id") ON DELETE SET NULL ON UPDATE CASCADE;
