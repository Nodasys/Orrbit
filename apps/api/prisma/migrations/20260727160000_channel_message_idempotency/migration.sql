-- Stable client identifiers make channel message creation idempotent across
-- reconnects and lost acknowledgements. PostgreSQL permits multiple NULLs.
ALTER TABLE "Message" ADD COLUMN "clientMessageId" TEXT;

CREATE UNIQUE INDEX "Message_authorId_channelId_clientMessageId_key"
ON "Message"("authorId", "channelId", "clientMessageId");

