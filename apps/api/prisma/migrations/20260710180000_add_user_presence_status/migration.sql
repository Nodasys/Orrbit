-- Add persistent user presence status fields.
CREATE TYPE "UserPresenceStatus" AS ENUM ('online', 'idle', 'do_not_disturb', 'invisible');

ALTER TABLE "User"
  ADD COLUMN "presenceStatus" "UserPresenceStatus" NOT NULL DEFAULT 'online',
  ADD COLUMN "presenceStatusUpdatedAt" TIMESTAMP(3);
