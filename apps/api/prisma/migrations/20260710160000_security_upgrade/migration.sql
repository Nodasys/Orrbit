-- Security upgrade: user auth fields, sessions, audit, encrypted message columns (step 1)

-- User security fields
ALTER TABLE "User"
ADD COLUMN "emailVerified" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "emailVerifiedAt" TIMESTAMP(3),
ADD COLUMN "usernameNormalized" TEXT,
ADD COLUMN "usernameChangedAt" TIMESTAMP(3),
ADD COLUMN "usernameChangeAvailableAt" TIMESTAMP(3),
ADD COLUMN "twoFactorEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "twoFactorSecretEncrypted" TEXT,
ADD COLUMN "pendingEmail" TEXT,
ADD COLUMN "pendingEmailTokenHash" TEXT,
ADD COLUMN "pendingEmailExpiresAt" TIMESTAMP(3);

UPDATE "User"
SET
  "username" = COALESCE(
    "username",
    LOWER(REGEXP_REPLACE(SPLIT_PART("email", '@', 1), '[^a-z0-9._-]', '', 'g'))
  ),
  "emailVerified" = true,
  "emailVerifiedAt" = COALESCE("emailVerifiedAt", NOW());

UPDATE "User"
SET "usernameNormalized" = LOWER(TRIM("username"))
WHERE "username" IS NOT NULL;

ALTER TABLE "User" ALTER COLUMN "displayName" DROP NOT NULL;
ALTER TABLE "User" ALTER COLUMN "username" SET NOT NULL;
ALTER TABLE "User" ALTER COLUMN "usernameNormalized" SET NOT NULL;

DROP INDEX IF EXISTS "User_username_idx";
CREATE UNIQUE INDEX "User_usernameNormalized_key" ON "User"("usernameNormalized");

-- Session / refresh token improvements
ALTER TABLE "UserSession" ADD COLUMN "expiresAt" TIMESTAMP(3);
ALTER TABLE "RefreshToken" ADD COLUMN "replacedByTokenId" UUID;

-- Security tables
CREATE TABLE "EmailVerificationToken" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "EmailVerificationToken_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "RecoveryCode" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "codeHash" TEXT NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RecoveryCode_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "LoginChallenge" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "sessionId" UUID,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "LoginChallenge_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "TwoFactorSetupChallenge" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "secretEncrypted" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TwoFactorSetupChallenge_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SecurityAuditLog" (
    "id" UUID NOT NULL,
    "userId" UUID,
    "action" TEXT NOT NULL,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SecurityAuditLog_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "EmailVerificationToken_tokenHash_key" ON "EmailVerificationToken"("tokenHash");
CREATE INDEX "EmailVerificationToken_userId_idx" ON "EmailVerificationToken"("userId");
CREATE INDEX "EmailVerificationToken_expiresAt_idx" ON "EmailVerificationToken"("expiresAt");
CREATE INDEX "RecoveryCode_userId_idx" ON "RecoveryCode"("userId");
CREATE UNIQUE INDEX "LoginChallenge_tokenHash_key" ON "LoginChallenge"("tokenHash");
CREATE INDEX "LoginChallenge_userId_idx" ON "LoginChallenge"("userId");
CREATE INDEX "LoginChallenge_expiresAt_idx" ON "LoginChallenge"("expiresAt");
CREATE INDEX "TwoFactorSetupChallenge_userId_idx" ON "TwoFactorSetupChallenge"("userId");
CREATE INDEX "SecurityAuditLog_userId_createdAt_idx" ON "SecurityAuditLog"("userId", "createdAt");
CREATE INDEX "SecurityAuditLog_action_createdAt_idx" ON "SecurityAuditLog"("action", "createdAt");

ALTER TABLE "EmailVerificationToken" ADD CONSTRAINT "EmailVerificationToken_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RecoveryCode" ADD CONSTRAINT "RecoveryCode_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LoginChallenge" ADD CONSTRAINT "LoginChallenge_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TwoFactorSetupChallenge" ADD CONSTRAINT "TwoFactorSetupChallenge_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SecurityAuditLog" ADD CONSTRAINT "SecurityAuditLog_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Message encryption columns (plaintext content kept until encrypt script runs)
ALTER TABLE "Message"
ADD COLUMN "encryptedContent" TEXT,
ADD COLUMN "contentIv" TEXT,
ADD COLUMN "contentAuthTag" TEXT,
ADD COLUMN "encryptionKeyVersion" INTEGER NOT NULL DEFAULT 1;

ALTER TABLE "ConversationMessage"
ADD COLUMN "encryptedContent" TEXT,
ADD COLUMN "contentIv" TEXT,
ADD COLUMN "contentAuthTag" TEXT,
ADD COLUMN "encryptionKeyVersion" INTEGER NOT NULL DEFAULT 1;

-- Attachment encryption schema (legacy rows cleared; re-upload required)
DELETE FROM "Attachment";

ALTER TABLE "Attachment"
ADD COLUMN "workspaceId" UUID,
ADD COLUMN "conversationMessageId" UUID,
ADD COLUMN "originalName" TEXT,
ADD COLUMN "encryptedPath" TEXT,
ADD COLUMN "iv" TEXT,
ADD COLUMN "authTag" TEXT,
ADD COLUMN "encryptionKeyVersion" INTEGER NOT NULL DEFAULT 1;

UPDATE "Attachment"
SET
  "originalName" = "fileName",
  "encryptedPath" = "storageKey"
WHERE "fileName" IS NOT NULL;

ALTER TABLE "Attachment" DROP COLUMN "fileName";
ALTER TABLE "Attachment" DROP COLUMN "storageKey";

ALTER TABLE "Attachment" ALTER COLUMN "originalName" SET NOT NULL;
ALTER TABLE "Attachment" ALTER COLUMN "encryptedPath" SET NOT NULL;
ALTER TABLE "Attachment" ALTER COLUMN "iv" SET NOT NULL;
ALTER TABLE "Attachment" ALTER COLUMN "authTag" SET NOT NULL;

CREATE INDEX "Attachment_conversationMessageId_idx" ON "Attachment"("conversationMessageId");
CREATE INDEX "Attachment_workspaceId_idx" ON "Attachment"("workspaceId");

ALTER TABLE "Attachment" ADD CONSTRAINT "Attachment_conversationMessageId_fkey"
FOREIGN KEY ("conversationMessageId") REFERENCES "ConversationMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;
