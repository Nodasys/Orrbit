-- CreateEnum
CREATE TYPE "StatusIncidentLifecycle" AS ENUM ('investigating', 'identified', 'fix_in_progress', 'monitoring', 'resolved');

-- CreateEnum
CREATE TYPE "StatusMaintenanceLifecycle" AS ENUM ('scheduled', 'in_progress', 'completed', 'cancelled');

-- CreateEnum
CREATE TYPE "StatusDayOverall" AS ENUM ('operational', 'minor', 'partial', 'major', 'maintenance', 'no_data');

-- CreateTable
CREATE TABLE "StatusIncident" (
    "id" UUID NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "lifecycle" "StatusIncidentLifecycle" NOT NULL DEFAULT 'investigating',
    "affectedCapabilities" JSONB NOT NULL DEFAULT '[]',
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),
    "createdByUserId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StatusIncident_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StatusIncidentUpdate" (
    "id" UUID NOT NULL,
    "incidentId" UUID NOT NULL,
    "lifecycle" "StatusIncidentLifecycle" NOT NULL,
    "body" VARCHAR(1000) NOT NULL,
    "createdByUserId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StatusIncidentUpdate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StatusMaintenance" (
    "id" UUID NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "body" VARCHAR(1000),
    "lifecycle" "StatusMaintenanceLifecycle" NOT NULL DEFAULT 'scheduled',
    "affectedCapabilities" JSONB NOT NULL DEFAULT '[]',
    "plannedStartAt" TIMESTAMP(3) NOT NULL,
    "plannedEndAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdByUserId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StatusMaintenance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StatusDailySummary" (
    "id" UUID NOT NULL,
    "date" VARCHAR(10) NOT NULL,
    "overall" "StatusDayOverall" NOT NULL DEFAULT 'no_data',
    "incidentCount" INTEGER NOT NULL DEFAULT 0,
    "title" VARCHAR(160),
    "hasMonitoringCoverage" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StatusDailySummary_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StatusIncident_lifecycle_startedAt_idx" ON "StatusIncident"("lifecycle", "startedAt");

-- CreateIndex
CREATE INDEX "StatusIncident_resolvedAt_idx" ON "StatusIncident"("resolvedAt");

-- CreateIndex
CREATE INDEX "StatusIncidentUpdate_incidentId_createdAt_idx" ON "StatusIncidentUpdate"("incidentId", "createdAt");

-- CreateIndex
CREATE INDEX "StatusMaintenance_lifecycle_plannedStartAt_idx" ON "StatusMaintenance"("lifecycle", "plannedStartAt");

-- CreateIndex
CREATE UNIQUE INDEX "StatusDailySummary_date_key" ON "StatusDailySummary"("date");

-- AddForeignKey
ALTER TABLE "StatusIncidentUpdate" ADD CONSTRAINT "StatusIncidentUpdate_incidentId_fkey" FOREIGN KEY ("incidentId") REFERENCES "StatusIncident"("id") ON DELETE CASCADE ON UPDATE CASCADE;
