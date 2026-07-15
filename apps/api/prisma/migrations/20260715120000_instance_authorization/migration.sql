-- Instance authorization model

ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "instancePermissionOverrides" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "lastLoginAt" TIMESTAMP(3);

CREATE TABLE IF NOT EXISTS "InstanceRole" (
    "id" UUID NOT NULL,
    "builtInKey" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "color" TEXT NOT NULL DEFAULT '#f97316',
    "position" INTEGER NOT NULL DEFAULT 0,
    "permissions" JSONB NOT NULL DEFAULT '{}',
    "isBuiltIn" BOOLEAN NOT NULL DEFAULT false,
    "isManaged" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InstanceRole_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "InstanceRole_builtInKey_key" ON "InstanceRole"("builtInKey");
CREATE UNIQUE INDEX IF NOT EXISTS "InstanceRole_name_key" ON "InstanceRole"("name");
CREATE INDEX IF NOT EXISTS "InstanceRole_position_idx" ON "InstanceRole"("position");

CREATE TABLE IF NOT EXISTS "InstanceRoleAssignment" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "roleId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InstanceRoleAssignment_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "InstanceRoleAssignment_userId_roleId_key" ON "InstanceRoleAssignment"("userId", "roleId");
CREATE INDEX IF NOT EXISTS "InstanceRoleAssignment_userId_idx" ON "InstanceRoleAssignment"("userId");
CREATE INDEX IF NOT EXISTS "InstanceRoleAssignment_roleId_idx" ON "InstanceRoleAssignment"("roleId");

ALTER TABLE "InstanceRoleAssignment" ADD CONSTRAINT "InstanceRoleAssignment_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "InstanceRoleAssignment" ADD CONSTRAINT "InstanceRoleAssignment_roleId_fkey"
  FOREIGN KEY ("roleId") REFERENCES "InstanceRole"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE UNIQUE INDEX IF NOT EXISTS "User_single_instance_owner_idx"
  ON "User" ("isInstanceOwner")
  WHERE "isInstanceOwner" = true;

-- Seed built-in roles
INSERT INTO "InstanceRole" ("id", "builtInKey", "name", "description", "color", "position", "permissions", "isBuiltIn", "isManaged", "updatedAt")
VALUES
  (gen_random_uuid(), 'owner', 'Owner', 'Full control of this Orrbit instance.', '#f97316', 1000000, '{}'::jsonb, true, true, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'administrator', 'Administrator', 'Manage members, settings, backups, and updates.', '#6366f1', 900000, '{}'::jsonb, true, true, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'member', 'Member', 'Use Orrbit with standard permissions.', '#64748b', 100, '{}'::jsonb, true, true, CURRENT_TIMESTAMP)
ON CONFLICT ("builtInKey") DO NOTHING;

-- Assign Owner role to existing instance owners
INSERT INTO "InstanceRoleAssignment" ("id", "userId", "roleId", "createdAt")
SELECT gen_random_uuid(), u."id", r."id", CURRENT_TIMESTAMP
FROM "User" u
JOIN "InstanceRole" r ON r."builtInKey" = 'owner'
WHERE u."isInstanceOwner" = true
ON CONFLICT DO NOTHING;

-- Assign Member role to users without any instance role
INSERT INTO "InstanceRoleAssignment" ("id", "userId", "roleId", "createdAt")
SELECT gen_random_uuid(), u."id", r."id", CURRENT_TIMESTAMP
FROM "User" u
JOIN "InstanceRole" r ON r."builtInKey" = 'member'
WHERE u."deletedAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "InstanceRoleAssignment" ira WHERE ira."userId" = u."id")
ON CONFLICT DO NOTHING;
