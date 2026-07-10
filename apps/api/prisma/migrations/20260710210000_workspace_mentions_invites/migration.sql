-- Workspace visibility, icon, invites, and message mentions/references

CREATE TYPE "WorkspaceVisibility" AS ENUM ('private', 'internal');

ALTER TABLE "Workspace"
  ADD COLUMN "iconUrl" TEXT,
  ADD COLUMN "visibility" "WorkspaceVisibility" NOT NULL DEFAULT 'private';

CREATE INDEX "Workspace_visibility_idx" ON "Workspace"("visibility");

CREATE TABLE "MessageMention" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "messageId" UUID NOT NULL,
  "mentionedUserId" UUID NOT NULL,
  "mentionedByUserId" UUID NOT NULL,
  "workspaceId" UUID NOT NULL,
  "channelId" UUID NOT NULL,
  "readAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MessageMention_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "MessageChannelReference" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "messageId" UUID NOT NULL,
  "channelId" UUID NOT NULL,
  "workspaceId" UUID NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MessageChannelReference_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "WorkspaceInvite" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "workspaceId" UUID NOT NULL,
  "code" TEXT NOT NULL,
  "createdById" UUID NOT NULL,
  "expiresAt" TIMESTAMP(3),
  "maxUses" INTEGER,
  "usesCount" INTEGER NOT NULL DEFAULT 0,
  "revokedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WorkspaceInvite_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "MessageMention_messageId_mentionedUserId_key" ON "MessageMention"("messageId", "mentionedUserId");
CREATE INDEX "MessageMention_mentionedUserId_createdAt_idx" ON "MessageMention"("mentionedUserId", "createdAt");
CREATE INDEX "MessageMention_workspaceId_mentionedUserId_createdAt_idx" ON "MessageMention"("workspaceId", "mentionedUserId", "createdAt");
CREATE INDEX "MessageMention_messageId_idx" ON "MessageMention"("messageId");

CREATE UNIQUE INDEX "MessageChannelReference_messageId_channelId_key" ON "MessageChannelReference"("messageId", "channelId");
CREATE INDEX "MessageChannelReference_messageId_idx" ON "MessageChannelReference"("messageId");
CREATE INDEX "MessageChannelReference_channelId_idx" ON "MessageChannelReference"("channelId");

CREATE UNIQUE INDEX "WorkspaceInvite_code_key" ON "WorkspaceInvite"("code");
CREATE INDEX "WorkspaceInvite_workspaceId_createdAt_idx" ON "WorkspaceInvite"("workspaceId", "createdAt");
CREATE INDEX "WorkspaceInvite_code_idx" ON "WorkspaceInvite"("code");

ALTER TABLE "MessageMention"
  ADD CONSTRAINT "MessageMention_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "Message"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "MessageMention_mentionedUserId_fkey" FOREIGN KEY ("mentionedUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "MessageMention_mentionedByUserId_fkey" FOREIGN KEY ("mentionedByUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "MessageMention_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "MessageChannelReference"
  ADD CONSTRAINT "MessageChannelReference_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "Message"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "MessageChannelReference_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "Channel"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "MessageChannelReference_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "WorkspaceInvite"
  ADD CONSTRAINT "WorkspaceInvite_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "WorkspaceInvite_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
