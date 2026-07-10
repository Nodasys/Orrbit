-- Rename manual presence value idle -> away
ALTER TYPE "UserPresenceStatus" RENAME VALUE 'idle' TO 'away';
