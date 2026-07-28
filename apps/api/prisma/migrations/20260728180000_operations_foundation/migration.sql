CREATE TABLE "OperationalState" (
  "id" TEXT NOT NULL DEFAULT 'default',
  "maintenanceMode" BOOLEAN NOT NULL DEFAULT false,
  "maintenanceMessage" TEXT,
  "maintenanceEstimatedAt" TIMESTAMP(3),
  "nonEssentialJobsPaused" BOOLEAN NOT NULL DEFAULT false,
  "updatedByUserId" UUID,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OperationalState_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "OperationalAlert" (
  "id" UUID NOT NULL,
  "key" TEXT NOT NULL,
  "severity" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'active',
  "title" TEXT NOT NULL,
  "remediation" TEXT NOT NULL,
  "details" JSONB NOT NULL DEFAULT '{}',
  "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "recoveredAt" TIMESTAMP(3),
  "lastNotifiedAt" TIMESTAMP(3),
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "OperationalAlert_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "OperationalAlert_key_key" ON "OperationalAlert"("key");
CREATE INDEX "OperationalAlert_status_severity_lastSeenAt_idx"
  ON "OperationalAlert"("status", "severity", "lastSeenAt");
