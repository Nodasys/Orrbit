-- Account lifecycle and registration policy foundations.
CREATE TYPE "AccountState" AS ENUM (
  'pending_verification',
  'pending_approval',
  'active',
  'disabled',
  'locked',
  'deletion_pending',
  'deleted'
);

CREATE TYPE "RegistrationPolicy" AS ENUM (
  'open',
  'invitation_only',
  'approval_required',
  'disabled'
);

ALTER TABLE "User"
  ADD COLUMN "accountState" "AccountState" NOT NULL DEFAULT 'active',
  ADD COLUMN "onboardingVersion" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "onboardingCompletedAt" TIMESTAMP(3);

-- Preserve legacy account behavior while representing disabled/deleted users explicitly.
UPDATE "User" SET "accountState" = 'deleted' WHERE "deletedAt" IS NOT NULL;
UPDATE "User" SET "accountState" = 'disabled'
WHERE "deletedAt" IS NULL AND "disabledAt" IS NOT NULL;

ALTER TABLE "EmailVerificationToken"
  ADD COLUMN "usedAt" TIMESTAMP(3);

ALTER TABLE "Installation"
  ADD COLUMN "registrationPolicy" "RegistrationPolicy" NOT NULL DEFAULT 'open';

CREATE TABLE "PasswordResetToken" (
  "id" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "usedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PasswordResetToken_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PasswordResetToken_tokenHash_key"
  ON "PasswordResetToken"("tokenHash");
CREATE INDEX "PasswordResetToken_userId_expiresAt_idx"
  ON "PasswordResetToken"("userId", "expiresAt");
CREATE INDEX "PasswordResetToken_expiresAt_idx"
  ON "PasswordResetToken"("expiresAt");

CREATE TABLE "RegistrationOperation" (
  "id" UUID NOT NULL,
  "operationKey" VARCHAR(128) NOT NULL,
  "email" TEXT NOT NULL,
  "userId" UUID,
  "invitationId" UUID,
  "status" VARCHAR(32) NOT NULL DEFAULT 'pending',
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "RegistrationOperation_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "RegistrationOperation_operationKey_key"
  ON "RegistrationOperation"("operationKey");
CREATE INDEX "RegistrationOperation_email_createdAt_idx"
  ON "RegistrationOperation"("email", "createdAt");
CREATE INDEX "RegistrationOperation_expiresAt_idx"
  ON "RegistrationOperation"("expiresAt");

CREATE TABLE "WorkspaceInviteAcceptance" (
  "id" UUID NOT NULL,
  "inviteId" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WorkspaceInviteAcceptance_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "WorkspaceInviteAcceptance_inviteId_userId_key"
  ON "WorkspaceInviteAcceptance"("inviteId", "userId");
CREATE INDEX "WorkspaceInviteAcceptance_userId_createdAt_idx"
  ON "WorkspaceInviteAcceptance"("userId", "createdAt");

ALTER TABLE "PasswordResetToken"
  ADD CONSTRAINT "PasswordResetToken_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RegistrationOperation"
  ADD CONSTRAINT "RegistrationOperation_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "RegistrationOperation"
  ADD CONSTRAINT "RegistrationOperation_invitationId_fkey"
  FOREIGN KEY ("invitationId") REFERENCES "WorkspaceInvite"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "WorkspaceInviteAcceptance"
  ADD CONSTRAINT "WorkspaceInviteAcceptance_inviteId_fkey"
  FOREIGN KEY ("inviteId") REFERENCES "WorkspaceInvite"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WorkspaceInviteAcceptance"
  ADD CONSTRAINT "WorkspaceInviteAcceptance_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
