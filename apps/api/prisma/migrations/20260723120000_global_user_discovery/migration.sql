CREATE EXTENSION IF NOT EXISTS pg_trgm;

ALTER TABLE "ContactRelationship" ADD COLUMN "pairKey" TEXT;

UPDATE "ContactRelationship"
SET "pairKey" = CASE
  WHEN "ownerId"::text < "peerId"::text
    THEN "ownerId"::text || ':' || "peerId"::text
  ELSE "peerId"::text || ':' || "ownerId"::text
END;

WITH ranked AS (
  SELECT
    "id",
    ROW_NUMBER() OVER (
      PARTITION BY "pairKey"
      ORDER BY
        CASE "status" WHEN 'accepted' THEN 0 WHEN 'pending' THEN 1 ELSE 2 END,
        "acceptedAt" DESC NULLS LAST,
        "createdAt" ASC
    ) AS row_number
  FROM "ContactRelationship"
)
DELETE FROM "ContactRelationship"
WHERE "id" IN (SELECT "id" FROM ranked WHERE row_number > 1);

ALTER TABLE "ContactRelationship" ALTER COLUMN "pairKey" SET NOT NULL;
CREATE UNIQUE INDEX "ContactRelationship_pairKey_key" ON "ContactRelationship"("pairKey");

CREATE INDEX "User_usernameNormalized_trgm_idx"
  ON "User" USING GIN ("usernameNormalized" gin_trgm_ops);
CREATE INDEX "User_displayName_trgm_idx"
  ON "User" USING GIN (LOWER(COALESCE("displayName", '')) gin_trgm_ops);
