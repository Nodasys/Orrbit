-- Finalize message encryption: requires encrypt-existing-messages.ts on populated databases.

ALTER TABLE "Message" DROP COLUMN "content";
ALTER TABLE "Message" ALTER COLUMN "encryptedContent" SET NOT NULL;
ALTER TABLE "Message" ALTER COLUMN "contentIv" SET NOT NULL;
ALTER TABLE "Message" ALTER COLUMN "contentAuthTag" SET NOT NULL;

ALTER TABLE "ConversationMessage" DROP COLUMN "content";
ALTER TABLE "ConversationMessage" ALTER COLUMN "encryptedContent" SET NOT NULL;
ALTER TABLE "ConversationMessage" ALTER COLUMN "contentIv" SET NOT NULL;
ALTER TABLE "ConversationMessage" ALTER COLUMN "contentAuthTag" SET NOT NULL;
