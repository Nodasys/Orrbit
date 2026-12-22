-- Accounts on other services (Discord, GitHub, Steam) linked to a profile. No tokens are stored.

-- CreateEnum
CREATE TYPE "LinkedAccountProvider" AS ENUM ('discord', 'github', 'steam');

-- CreateTable
CREATE TABLE "LinkedAccount" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "provider" "LinkedAccountProvider" NOT NULL,
    "externalId" VARCHAR(64) NOT NULL,
    "username" VARCHAR(100) NOT NULL,
    "displayName" VARCHAR(100),
    "profileUrl" VARCHAR(300),
    "visible" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LinkedAccount_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LinkedAccount_userId_provider_key" ON "LinkedAccount"("userId", "provider");

-- CreateIndex
CREATE UNIQUE INDEX "LinkedAccount_provider_externalId_key" ON "LinkedAccount"("provider", "externalId");

-- AddForeignKey
ALTER TABLE "LinkedAccount" ADD CONSTRAINT "LinkedAccount_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
