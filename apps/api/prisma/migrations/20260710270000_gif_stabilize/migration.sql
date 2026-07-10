-- Stabilize GIF schema: remove Tenor, rename library table, extend models.

UPDATE "WorkspaceGifSettings" SET "provider" = 'internal' WHERE "provider" = 'tenor';
UPDATE "WorkspaceGifSettings" SET "safeSearchLevel" = 'workplace' WHERE "safeSearchLevel" = 'off';

CREATE TYPE "GifProviderMode_new" AS ENUM ('disabled', 'internal', 'giphy', 'custom');
ALTER TABLE "WorkspaceGifSettings" ALTER COLUMN "provider" DROP DEFAULT;
ALTER TABLE "WorkspaceGifSettings"
  ALTER COLUMN "provider" TYPE "GifProviderMode_new"
  USING ("provider"::text::"GifProviderMode_new");
ALTER TABLE "WorkspaceGifSettings" ALTER COLUMN "provider" SET DEFAULT 'internal';
DROP TYPE "GifProviderMode";
ALTER TYPE "GifProviderMode_new" RENAME TO "GifProviderMode";

CREATE TYPE "GifSafeSearchLevel_new" AS ENUM ('strict', 'workplace', 'moderate');
ALTER TABLE "WorkspaceGifSettings" ALTER COLUMN "safeSearchLevel" DROP DEFAULT;
ALTER TABLE "WorkspaceGifSettings"
  ALTER COLUMN "safeSearchLevel" TYPE "GifSafeSearchLevel_new"
  USING (
    CASE "safeSearchLevel"::text
      WHEN 'off' THEN 'workplace'
      ELSE "safeSearchLevel"::text
    END::"GifSafeSearchLevel_new"
  );
ALTER TABLE "WorkspaceGifSettings" ALTER COLUMN "safeSearchLevel" SET DEFAULT 'workplace';
DROP TYPE "GifSafeSearchLevel";
ALTER TYPE "GifSafeSearchLevel_new" RENAME TO "GifSafeSearchLevel";

ALTER TABLE "WorkspaceGifLibraryItem" RENAME TO "WorkspaceGif";

ALTER TABLE "WorkspaceGif" ADD COLUMN IF NOT EXISTS "previewPath" TEXT;
ALTER TABLE "WorkspaceGif" ADD COLUMN IF NOT EXISTS "checksum" TEXT;
ALTER TABLE "WorkspaceGif" ADD COLUMN IF NOT EXISTS "isApproved" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "WorkspaceGif" ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3);

ALTER TABLE "WorkspaceGifSettings" ADD COLUMN IF NOT EXISTS "requireApproval" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "WorkspaceGifSettings" ADD COLUMN IF NOT EXISTS "hourlyRequestCap" INTEGER NOT NULL DEFAULT 30;
ALTER TABLE "WorkspaceGifSettings" ADD COLUMN IF NOT EXISTS "dailyRequestCap" INTEGER NOT NULL DEFAULT 200;
ALTER TABLE "WorkspaceGifSettings" ADD COLUMN IF NOT EXISTS "internalStorageLimitBytes" BIGINT NOT NULL DEFAULT 524288000;
ALTER TABLE "WorkspaceGifSettings" ALTER COLUMN "searchLimitPerMinute" SET DEFAULT 5;
UPDATE "WorkspaceGifSettings" SET "searchLimitPerMinute" = 5 WHERE "searchLimitPerMinute" > 5;
ALTER TABLE "WorkspaceGifSettings" DROP COLUMN IF EXISTS "cacheTtlSeconds";

ALTER TABLE "GifEmbed" ADD COLUMN IF NOT EXISTS "type" TEXT NOT NULL DEFAULT 'gif';
ALTER TABLE "GifEmbed" ADD COLUMN IF NOT EXISTS "internalGifId" UUID;
ALTER TABLE "GifEmbed" ALTER COLUMN "providerGifId" DROP NOT NULL;
CREATE INDEX IF NOT EXISTS "GifEmbed_internalGifId_idx" ON "GifEmbed"("internalGifId");

ALTER TABLE "UserGifFavorite" ADD COLUMN IF NOT EXISTS "workspaceId" UUID;
UPDATE "UserGifFavorite" uf
SET "workspaceId" = (
  SELECT wm."workspaceId"
  FROM "WorkspaceMember" wm
  WHERE wm."userId" = uf."userId"
  ORDER BY wm."createdAt" ASC
  LIMIT 1
)
WHERE "workspaceId" IS NULL;
ALTER TABLE "UserGifFavorite" ALTER COLUMN "workspaceId" SET NOT NULL;
ALTER TABLE "UserGifFavorite" ADD COLUMN IF NOT EXISTS "internalGifId" UUID;
ALTER TABLE "UserGifFavorite" ALTER COLUMN "providerGifId" DROP NOT NULL;

DROP INDEX IF EXISTS "UserGifFavorite_userId_provider_providerGifId_key";
CREATE UNIQUE INDEX "UserGifFavorite_userId_workspaceId_provider_providerGifId_internalGifId_key"
  ON "UserGifFavorite"("userId", "workspaceId", "provider", "providerGifId", "internalGifId");
DROP INDEX IF EXISTS "UserGifFavorite_userId_createdAt_idx";
CREATE INDEX "UserGifFavorite_userId_workspaceId_createdAt_idx"
  ON "UserGifFavorite"("userId", "workspaceId", "createdAt");

CREATE TABLE IF NOT EXISTS "UserRecentGif" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "workspaceId" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "providerGifId" TEXT,
    "internalGifId" UUID,
    "usedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "UserRecentGif_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "UserRecentGif_userId_workspaceId_usedAt_idx"
  ON "UserRecentGif"("userId", "workspaceId", "usedAt");
ALTER TABLE "UserRecentGif" ADD CONSTRAINT "UserRecentGif_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE INDEX IF NOT EXISTS "WorkspaceGif_workspaceId_deletedAt_idx" ON "WorkspaceGif"("workspaceId", "deletedAt");
