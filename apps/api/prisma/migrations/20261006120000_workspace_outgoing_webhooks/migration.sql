-- CreateEnum
CREATE TYPE "OutgoingWebhookProvider" AS ENUM ('discord', 'slack', 'generic');

-- CreateTable
CREATE TABLE "WorkspaceOutgoingWebhook" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "provider" "OutgoingWebhookProvider" NOT NULL,
    "name" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "events" TEXT[] NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "lastAnnouncedVersion" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkspaceOutgoingWebhook_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "WorkspaceOutgoingWebhook_workspaceId_idx" ON "WorkspaceOutgoingWebhook"("workspaceId");

-- AddForeignKey
ALTER TABLE "WorkspaceOutgoingWebhook" ADD CONSTRAINT "WorkspaceOutgoingWebhook_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
