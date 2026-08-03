CREATE TYPE "ChannelKind" AS ENUM ('TEXT', 'VOICE', 'STAGE');
CREATE TYPE "VoiceCallMode" AS ENUM ('VOICE', 'VIDEO');
CREATE TYPE "VoiceCallStatus" AS ENUM ('RINGING', 'ACTIVE', 'ENDED');

ALTER TABLE "Channel"
  ADD COLUMN "kind" "ChannelKind" NOT NULL DEFAULT 'TEXT',
  ADD COLUMN "categoryId" UUID,
  ADD COLUMN "position" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "userLimit" INTEGER,
  ADD COLUMN "voiceBitrate" INTEGER NOT NULL DEFAULT 64000,
  ADD COLUMN "voiceRegion" TEXT,
  ADD COLUMN "videoEnabled" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "screenShareEnabled" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "mediaRoomId" UUID,
  ADD COLUMN "textChannelId" UUID;

CREATE TABLE "ChannelCategory" (
  "id" UUID NOT NULL,
  "workspaceId" UUID NOT NULL,
  "name" TEXT NOT NULL,
  "position" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ChannelCategory_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "VoiceModerationState" (
  "id" UUID NOT NULL,
  "workspaceId" UUID NOT NULL,
  "channelId" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "serverMuted" BOOLEAN NOT NULL DEFAULT false,
  "serverDeafened" BOOLEAN NOT NULL DEFAULT false,
  "videoAllowed" BOOLEAN NOT NULL DEFAULT true,
  "screenShareAllowed" BOOLEAN NOT NULL DEFAULT true,
  "disconnectedAt" TIMESTAMP(3),
  "updatedById" UUID,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "VoiceModerationState_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "VoiceCall" (
  "id" UUID NOT NULL,
  "dmConversationId" UUID NOT NULL,
  "mediaRoomId" UUID NOT NULL,
  "startedById" UUID NOT NULL,
  "mode" "VoiceCallMode" NOT NULL DEFAULT 'VOICE',
  "status" "VoiceCallStatus" NOT NULL DEFAULT 'RINGING',
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "answeredAt" TIMESTAMP(3),
  "endedAt" TIMESTAMP(3),
  "endReason" TEXT,
  "peakParticipants" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "VoiceCall_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "VoiceCallParticipant" (
  "id" UUID NOT NULL,
  "callId" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "invitedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "joinedAt" TIMESTAMP(3),
  "leftAt" TIMESTAMP(3),
  "declinedAt" TIMESTAMP(3),
  "serverMuted" BOOLEAN NOT NULL DEFAULT false,
  "serverDeafened" BOOLEAN NOT NULL DEFAULT false,
  "videoAllowed" BOOLEAN NOT NULL DEFAULT true,
  "screenShareAllowed" BOOLEAN NOT NULL DEFAULT true,
  "disconnectedAt" TIMESTAMP(3),
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "VoiceCallParticipant_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Channel_mediaRoomId_key" ON "Channel"("mediaRoomId");
CREATE INDEX "Channel_workspaceId_kind_position_idx" ON "Channel"("workspaceId", "kind", "position");
CREATE INDEX "Channel_categoryId_position_idx" ON "Channel"("categoryId", "position");
CREATE UNIQUE INDEX "ChannelCategory_workspaceId_name_key" ON "ChannelCategory"("workspaceId", "name");
CREATE INDEX "ChannelCategory_workspaceId_position_idx" ON "ChannelCategory"("workspaceId", "position");
CREATE UNIQUE INDEX "VoiceModerationState_channelId_userId_key" ON "VoiceModerationState"("channelId", "userId");
CREATE INDEX "VoiceModerationState_workspaceId_userId_idx" ON "VoiceModerationState"("workspaceId", "userId");
CREATE UNIQUE INDEX "VoiceCall_mediaRoomId_key" ON "VoiceCall"("mediaRoomId");
CREATE INDEX "VoiceCall_dmConversationId_status_startedAt_idx" ON "VoiceCall"("dmConversationId", "status", "startedAt");
CREATE INDEX "VoiceCall_status_startedAt_idx" ON "VoiceCall"("status", "startedAt");
CREATE UNIQUE INDEX "VoiceCallParticipant_callId_userId_key" ON "VoiceCallParticipant"("callId", "userId");
CREATE INDEX "VoiceCallParticipant_userId_invitedAt_idx" ON "VoiceCallParticipant"("userId", "invitedAt");
CREATE INDEX "VoiceCallParticipant_callId_joinedAt_leftAt_idx" ON "VoiceCallParticipant"("callId", "joinedAt", "leftAt");

ALTER TABLE "Channel"
  ADD CONSTRAINT "Channel_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "ChannelCategory"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "Channel_textChannelId_fkey" FOREIGN KEY ("textChannelId") REFERENCES "Channel"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ChannelCategory" ADD CONSTRAINT "ChannelCategory_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VoiceModerationState"
  ADD CONSTRAINT "VoiceModerationState_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "VoiceModerationState_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "Channel"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "VoiceModerationState_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VoiceCall"
  ADD CONSTRAINT "VoiceCall_dmConversationId_fkey" FOREIGN KEY ("dmConversationId") REFERENCES "DmConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "VoiceCall_startedById_fkey" FOREIGN KEY ("startedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "VoiceCallParticipant"
  ADD CONSTRAINT "VoiceCallParticipant_callId_fkey" FOREIGN KEY ("callId") REFERENCES "VoiceCall"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "VoiceCallParticipant_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Channel" ADD CONSTRAINT "Channel_userLimit_check" CHECK ("userLimit" IS NULL OR ("userLimit" BETWEEN 1 AND 99));
ALTER TABLE "Channel" ADD CONSTRAINT "Channel_voiceBitrate_check" CHECK ("voiceBitrate" BETWEEN 16000 AND 128000);
ALTER TABLE "Channel" ADD CONSTRAINT "Channel_voice_shape_check" CHECK (
  ("kind" = 'TEXT' AND "mediaRoomId" IS NULL) OR
  ("kind" IN ('VOICE', 'STAGE') AND "mediaRoomId" IS NOT NULL)
);
ALTER TABLE "VoiceCall" ADD CONSTRAINT "VoiceCall_peakParticipants_check" CHECK ("peakParticipants" >= 0);

UPDATE "FeatureFlag"
SET "defaultValue" = true,
    "safeFallback" = false,
    "rules" = '[{"enabled":true,"channels":["stable","beta","internal"]}]'::jsonb,
    "revision" = "revision" + 1,
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "id" IN ('voiceCalls', 'videoCalls');
