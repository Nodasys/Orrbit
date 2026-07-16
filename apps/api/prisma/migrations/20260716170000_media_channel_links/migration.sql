-- Channel media attachments (link media domain to channel messages)

ALTER TABLE "MediaAttachment" ADD COLUMN IF NOT EXISTS "channelId" UUID;
ALTER TABLE "MediaUploadSession" ADD COLUMN IF NOT EXISTS "channelId" UUID;

CREATE INDEX IF NOT EXISTS "MediaAttachment_channelId_createdAt_idx" ON "MediaAttachment"("channelId", "createdAt");

ALTER TABLE "MediaAttachment" DROP CONSTRAINT IF EXISTS "MediaAttachment_channelId_fkey";
ALTER TABLE "MediaAttachment" ADD CONSTRAINT "MediaAttachment_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "Channel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "MediaUploadSession" DROP CONSTRAINT IF EXISTS "MediaUploadSession_channelId_fkey";
ALTER TABLE "MediaUploadSession" ADD CONSTRAINT "MediaUploadSession_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "Channel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "MediaMessageLink" DROP CONSTRAINT IF EXISTS "MediaMessageLink_channelMessageId_fkey";
ALTER TABLE "MediaMessageLink" ADD CONSTRAINT "MediaMessageLink_channelMessageId_fkey" FOREIGN KEY ("channelMessageId") REFERENCES "Message"("id") ON DELETE CASCADE ON UPDATE CASCADE;

DROP INDEX IF EXISTS "MediaMessageLink_channelMessageId_idx";
CREATE INDEX IF NOT EXISTS "MediaMessageLink_channelMessageId_sortOrder_idx" ON "MediaMessageLink"("channelMessageId", "sortOrder");

CREATE UNIQUE INDEX IF NOT EXISTS "MediaMessageLink_mediaAttachmentId_channelMessageId_key" ON "MediaMessageLink"("mediaAttachmentId", "channelMessageId");
