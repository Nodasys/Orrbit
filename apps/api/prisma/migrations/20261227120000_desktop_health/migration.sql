-- Desktop crash reports, version starts and rollout halts. Sent only with consent; no account,
-- IP address or message content is stored.

-- CreateTable
CREATE TABLE "DesktopCrashReport" (
    "id" UUID NOT NULL,
    "installationHash" VARCHAR(64) NOT NULL,
    "appVersion" VARCHAR(32) NOT NULL,
    "channel" VARCHAR(16) NOT NULL,
    "platform" VARCHAR(16) NOT NULL,
    "arch" VARCHAR(16) NOT NULL,
    "osVersion" VARCHAR(64),
    "electronVersion" VARCHAR(32),
    "kind" VARCHAR(32) NOT NULL,
    "process" VARCHAR(16) NOT NULL,
    "signature" VARCHAR(64) NOT NULL,
    "message" VARCHAR(500) NOT NULL,
    "stack" TEXT,
    "uptimeSeconds" INTEGER,
    "safeMode" BOOLEAN NOT NULL DEFAULT false,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DesktopCrashReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DesktopVersionStart" (
    "installationHash" VARCHAR(64) NOT NULL,
    "appVersion" VARCHAR(32) NOT NULL,
    "channel" VARCHAR(16) NOT NULL,
    "platform" VARCHAR(16) NOT NULL,
    "arch" VARCHAR(16) NOT NULL,
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DesktopVersionStart_pkey" PRIMARY KEY ("installationHash","appVersion","channel")
);

-- CreateTable
CREATE TABLE "DesktopRolloutHalt" (
    "channel" VARCHAR(16) NOT NULL,
    "version" VARCHAR(32) NOT NULL,
    "reason" VARCHAR(16) NOT NULL,
    "detail" VARCHAR(300),
    "haltedById" UUID,
    "haltedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DesktopRolloutHalt_pkey" PRIMARY KEY ("channel","version")
);

-- CreateIndex
CREATE INDEX "DesktopCrashReport_appVersion_channel_receivedAt_idx" ON "DesktopCrashReport"("appVersion", "channel", "receivedAt");

-- CreateIndex
CREATE INDEX "DesktopCrashReport_signature_receivedAt_idx" ON "DesktopCrashReport"("signature", "receivedAt");

-- CreateIndex
CREATE INDEX "DesktopCrashReport_receivedAt_idx" ON "DesktopCrashReport"("receivedAt");

-- CreateIndex
CREATE INDEX "DesktopVersionStart_appVersion_channel_idx" ON "DesktopVersionStart"("appVersion", "channel");

-- CreateIndex
CREATE INDEX "DesktopVersionStart_lastSeenAt_idx" ON "DesktopVersionStart"("lastSeenAt");
