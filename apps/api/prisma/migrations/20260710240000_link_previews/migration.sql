-- CreateEnum
CREATE TYPE "LinkPreviewStatus" AS ENUM ('pending', 'ready', 'failed', 'unsupported');

-- CreateTable
CREATE TABLE "LinkPreview" (
    "id" UUID NOT NULL,
    "url" TEXT NOT NULL,
    "normalizedUrl" TEXT NOT NULL,
    "domain" TEXT,
    "title" TEXT,
    "description" TEXT,
    "imageUrl" TEXT,
    "faviconUrl" TEXT,
    "status" "LinkPreviewStatus" NOT NULL DEFAULT 'pending',
    "fetchedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LinkPreview_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MessageLinkPreview" (
    "id" UUID NOT NULL,
    "messageId" UUID NOT NULL,
    "linkPreviewId" UUID NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MessageLinkPreview_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LinkPreview_normalizedUrl_key" ON "LinkPreview"("normalizedUrl");

-- CreateIndex
CREATE INDEX "LinkPreview_expiresAt_idx" ON "LinkPreview"("expiresAt");

-- CreateIndex
CREATE INDEX "MessageLinkPreview_messageId_idx" ON "MessageLinkPreview"("messageId");

-- CreateIndex
CREATE UNIQUE INDEX "MessageLinkPreview_messageId_linkPreviewId_key" ON "MessageLinkPreview"("messageId", "linkPreviewId");

-- AddForeignKey
ALTER TABLE "MessageLinkPreview" ADD CONSTRAINT "MessageLinkPreview_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "Message"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MessageLinkPreview" ADD CONSTRAINT "MessageLinkPreview_linkPreviewId_fkey" FOREIGN KEY ("linkPreviewId") REFERENCES "LinkPreview"("id") ON DELETE CASCADE ON UPDATE CASCADE;
