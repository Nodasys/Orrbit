-- Inline replies, thread metadata, reactions canonical emoji, emoji usage, thread participants

ALTER TABLE "Message" ADD COLUMN "replyToMessageId" UUID;
ALTER TABLE "Message" ADD COLUMN "threadReplyCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Message" ADD COLUMN "lastThreadReplyAt" TIMESTAMP(3);

ALTER TABLE "Message" ADD CONSTRAINT "Message_replyToMessageId_fkey"
  FOREIGN KEY ("replyToMessageId") REFERENCES "Message"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "Message_replyToMessageId_idx" ON "Message"("replyToMessageId");

ALTER TABLE "MessageReaction" ADD COLUMN "emojiUnified" TEXT;

UPDATE "MessageReaction"
SET "emojiUnified" = lower(regexp_replace(encode(convert_to("emoji", 'UTF8'), 'hex'), '(..)', '\1-', 'g'))
WHERE "emojiUnified" IS NULL;

UPDATE "MessageReaction" SET "emojiUnified" = 'unknown' WHERE "emojiUnified" IS NULL OR "emojiUnified" = '';

ALTER TABLE "MessageReaction" ALTER COLUMN "emojiUnified" SET NOT NULL;

ALTER TABLE "MessageReaction" DROP CONSTRAINT IF EXISTS "MessageReaction_messageId_userId_emoji_key";
ALTER TABLE "MessageReaction" ADD CONSTRAINT "MessageReaction_messageId_userId_emojiUnified_key"
  UNIQUE ("messageId", "userId", "emojiUnified");

CREATE TABLE "ThreadParticipant" (
  "id" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "threadRootMessageId" UUID NOT NULL,
  "lastReadAt" TIMESTAMP(3),
  "following" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ThreadParticipant_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ThreadParticipant_userId_threadRootMessageId_key"
  ON "ThreadParticipant"("userId", "threadRootMessageId");
CREATE INDEX "ThreadParticipant_threadRootMessageId_idx"
  ON "ThreadParticipant"("threadRootMessageId");

ALTER TABLE "ThreadParticipant" ADD CONSTRAINT "ThreadParticipant_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ThreadParticipant" ADD CONSTRAINT "ThreadParticipant_threadRootMessageId_fkey"
  FOREIGN KEY ("threadRootMessageId") REFERENCES "Message"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "UserEmojiUsage" (
  "id" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "emoji" TEXT NOT NULL,
  "emojiUnified" TEXT NOT NULL,
  "useCount" INTEGER NOT NULL DEFAULT 1,
  "lastUsedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "UserEmojiUsage_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "UserEmojiUsage_userId_emojiUnified_key"
  ON "UserEmojiUsage"("userId", "emojiUnified");
CREATE INDEX "UserEmojiUsage_userId_lastUsedAt_idx"
  ON "UserEmojiUsage"("userId", "lastUsedAt");

ALTER TABLE "UserEmojiUsage" ADD CONSTRAINT "UserEmojiUsage_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
