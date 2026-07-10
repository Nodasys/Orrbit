-- CreateEnum
CREATE TYPE "MessageContentType" AS ENUM ('text', 'gif', 'system');

-- AlterTable
ALTER TABLE "Workspace" ADD COLUMN "gifsEnabled" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "Message" ADD COLUMN "type" "MessageContentType" NOT NULL DEFAULT 'text';

-- CreateTable
CREATE TABLE "MessageLink" (
    "id" UUID NOT NULL,
    "messageId" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "channelId" UUID NOT NULL,
    "url" TEXT NOT NULL,
    "normalizedUrl" TEXT NOT NULL,
    "domain" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MessageLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GifEmbed" (
    "id" UUID NOT NULL,
    "messageId" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "providerGifId" TEXT NOT NULL,
    "title" TEXT,
    "originalUrl" TEXT NOT NULL,
    "previewUrl" TEXT NOT NULL,
    "width" INTEGER,
    "height" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GifEmbed_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserGifFavorite" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "providerGifId" TEXT NOT NULL,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserGifFavorite_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MessageLink_workspaceId_domain_idx" ON "MessageLink"("workspaceId", "domain");

-- CreateIndex
CREATE INDEX "MessageLink_workspaceId_normalizedUrl_idx" ON "MessageLink"("workspaceId", "normalizedUrl");

-- CreateIndex
CREATE INDEX "MessageLink_messageId_idx" ON "MessageLink"("messageId");

-- CreateIndex
CREATE INDEX "MessageLink_channelId_createdAt_idx" ON "MessageLink"("channelId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "GifEmbed_messageId_key" ON "GifEmbed"("messageId");

-- CreateIndex
CREATE INDEX "GifEmbed_provider_providerGifId_idx" ON "GifEmbed"("provider", "providerGifId");

-- CreateIndex
CREATE INDEX "UserGifFavorite_userId_createdAt_idx" ON "UserGifFavorite"("userId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "UserGifFavorite_userId_provider_providerGifId_key" ON "UserGifFavorite"("userId", "provider", "providerGifId");

-- AddForeignKey
ALTER TABLE "MessageLink" ADD CONSTRAINT "MessageLink_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "Message"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MessageLink" ADD CONSTRAINT "MessageLink_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MessageLink" ADD CONSTRAINT "MessageLink_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "Channel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GifEmbed" ADD CONSTRAINT "GifEmbed_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "Message"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserGifFavorite" ADD CONSTRAINT "UserGifFavorite_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
