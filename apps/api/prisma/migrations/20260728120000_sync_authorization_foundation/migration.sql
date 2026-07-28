ALTER TABLE "Workspace" ADD COLUMN "permissionVersion" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "WorkspaceMember" ADD COLUMN "permissionOverrides" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "Message" ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "AuditEvent" ADD COLUMN "result" TEXT NOT NULL DEFAULT 'success';
ALTER TABLE "AuditEvent" ADD COLUMN "reason" TEXT;

CREATE TABLE "ChannelPermissionOverride" (
  "id" UUID NOT NULL,
  "channelId" UUID NOT NULL,
  "subjectType" TEXT NOT NULL,
  "subjectId" UUID NOT NULL,
  "permissions" JSONB NOT NULL DEFAULT '{}',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ChannelPermissionOverride_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ChannelPermissionOverride_channelId_fkey"
    FOREIGN KEY ("channelId") REFERENCES "Channel"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ChannelPermissionOverride_subjectType_check"
    CHECK ("subjectType" IN ('role', 'member'))
);
CREATE UNIQUE INDEX "ChannelPermissionOverride_channelId_subjectType_subjectId_key"
  ON "ChannelPermissionOverride"("channelId", "subjectType", "subjectId");
CREATE INDEX "ChannelPermissionOverride_channelId_idx" ON "ChannelPermissionOverride"("channelId");

CREATE TABLE "SyncScope" (
  "id" UUID NOT NULL,
  "kind" TEXT NOT NULL,
  "scopeId" UUID NOT NULL,
  "nextSequence" BIGINT NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SyncScope_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SyncScope_kind_check" CHECK ("kind" IN ('workspace', 'user'))
);
CREATE UNIQUE INDEX "SyncScope_kind_scopeId_key" ON "SyncScope"("kind", "scopeId");
CREATE INDEX "SyncScope_kind_scopeId_idx" ON "SyncScope"("kind", "scopeId");

CREATE TABLE "SyncEvent" (
  "id" UUID NOT NULL,
  "syncScopeId" UUID NOT NULL,
  "sequence" BIGINT NOT NULL,
  "type" TEXT NOT NULL,
  "workspaceId" UUID,
  "conversationId" UUID,
  "entityType" TEXT NOT NULL,
  "entityId" UUID NOT NULL,
  "entityVersion" INTEGER,
  "actorId" UUID,
  "payload" JSONB NOT NULL DEFAULT '{}',
  "schemaVersion" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "publishedAt" TIMESTAMP(3),
  CONSTRAINT "SyncEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SyncEvent_syncScopeId_fkey"
    FOREIGN KEY ("syncScopeId") REFERENCES "SyncScope"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "SyncEvent_syncScopeId_sequence_key" ON "SyncEvent"("syncScopeId", "sequence");
CREATE INDEX "SyncEvent_syncScopeId_sequence_idx" ON "SyncEvent"("syncScopeId", "sequence");
CREATE INDEX "SyncEvent_publishedAt_createdAt_idx" ON "SyncEvent"("publishedAt", "createdAt");
CREATE INDEX "SyncEvent_workspaceId_createdAt_idx" ON "SyncEvent"("workspaceId", "createdAt");

CREATE TABLE "SyncCursor" (
  "id" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "deviceId" TEXT NOT NULL,
  "syncScopeId" UUID NOT NULL,
  "sequence" BIGINT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SyncCursor_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SyncCursor_syncScopeId_fkey"
    FOREIGN KEY ("syncScopeId") REFERENCES "SyncScope"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "SyncCursor_userId_deviceId_syncScopeId_key"
  ON "SyncCursor"("userId", "deviceId", "syncScopeId");
CREATE INDEX "SyncCursor_syncScopeId_sequence_idx" ON "SyncCursor"("syncScopeId", "sequence");
CREATE INDEX "SyncCursor_userId_updatedAt_idx" ON "SyncCursor"("userId", "updatedAt");
