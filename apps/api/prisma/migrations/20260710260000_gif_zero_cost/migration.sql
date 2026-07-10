-- CreateEnum
CREATE TYPE "GifProviderMode" AS ENUM ('disabled', 'internal', 'tenor', 'giphy', 'custom');

-- CreateEnum
CREATE TYPE "GifSafeSearchLevel" AS ENUM ('workplace', 'strict', 'off');

-- CreateTable
CREATE TABLE "WorkspaceGifSettings" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "provider" "GifProviderMode" NOT NULL DEFAULT 'internal',
    "encryptedApiKey" TEXT,
    "keyIv" TEXT,
    "keyAuthTag" TEXT,
    "keyVersion" INTEGER,
    "safeSearchLevel" "GifSafeSearchLevel" NOT NULL DEFAULT 'workplace',
    "uploadsEnabled" BOOLEAN NOT NULL DEFAULT true,
    "searchLimitPerMinute" INTEGER NOT NULL DEFAULT 30,
    "cacheTtlSeconds" INTEGER NOT NULL DEFAULT 300,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkspaceGifSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkspaceGifLibraryItem" (
    "id" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "title" TEXT,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "storagePath" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "width" INTEGER,
    "height" INTEGER,
    "uploadedById" UUID NOT NULL,
    "useCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkspaceGifLibraryItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WorkspaceGifSettings_workspaceId_key" ON "WorkspaceGifSettings"("workspaceId");

-- CreateIndex
CREATE INDEX "WorkspaceGifLibraryItem_workspaceId_createdAt_idx" ON "WorkspaceGifLibraryItem"("workspaceId", "createdAt");

-- CreateIndex
CREATE INDEX "WorkspaceGifLibraryItem_workspaceId_useCount_idx" ON "WorkspaceGifLibraryItem"("workspaceId", "useCount");

-- AddForeignKey
ALTER TABLE "WorkspaceGifSettings" ADD CONSTRAINT "WorkspaceGifSettings_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkspaceGifLibraryItem" ADD CONSTRAINT "WorkspaceGifLibraryItem_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkspaceGifLibraryItem" ADD CONSTRAINT "WorkspaceGifLibraryItem_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill default GIF settings for existing workspaces
INSERT INTO "WorkspaceGifSettings" ("id", "workspaceId", "provider", "safeSearchLevel", "uploadsEnabled", "searchLimitPerMinute", "cacheTtlSeconds", "createdAt", "updatedAt")
SELECT gen_random_uuid(), "id", 'internal', 'workplace', true, 30, 300, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "Workspace"
WHERE "deletedAt" IS NULL
ON CONFLICT ("workspaceId") DO NOTHING;
