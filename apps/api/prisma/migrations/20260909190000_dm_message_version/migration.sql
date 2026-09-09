-- Optimistic concurrency for DM message edits.
ALTER TABLE "DmMessage" ADD COLUMN IF NOT EXISTS "version" INTEGER NOT NULL DEFAULT 1;
