DROP INDEX "E2eeEnvelope_senderDeviceId_clientMessageId_key";
CREATE UNIQUE INDEX "E2eeEnvelope_senderDeviceId_recipientDeviceId_clientMessageId_key"
  ON "E2eeEnvelope"("senderDeviceId", "recipientDeviceId", "clientMessageId");

ALTER TABLE "E2eeEnvelope"
  ADD CONSTRAINT "E2eeEnvelope_recipientDeviceId_fkey"
  FOREIGN KEY ("recipientDeviceId") REFERENCES "CryptographicDevice"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE OR REPLACE FUNCTION "orrbit_require_eligible_envelope_devices"()
RETURNS TRIGGER AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "CryptographicDevice"
    WHERE "id" = NEW."senderDeviceId"
      AND "userId" = NEW."senderUserId"
      AND "state" = 'APPROVED'
      AND "revokedAt" IS NULL
      AND "protocolPublicBlob" IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM "DmMember"
        WHERE "conversationId" = NEW."conversationId"
          AND "userId" = NEW."senderUserId"
          AND "leftAt" IS NULL
      )
  ) THEN
    RAISE EXCEPTION 'eligible sender cryptographic device required'
      USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM "CryptographicDevice"
    WHERE "id" = NEW."recipientDeviceId"
      AND "state" = 'APPROVED'
      AND "revokedAt" IS NULL
      AND "protocolPublicBlob" IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM "DmMember"
        WHERE "conversationId" = NEW."conversationId"
          AND "userId" = "CryptographicDevice"."userId"
          AND "leftAt" IS NULL
      )
  ) THEN
    RAISE EXCEPTION 'eligible recipient cryptographic device required'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "E2eeEnvelope_eligible_devices_only"
BEFORE INSERT OR UPDATE OF
  "senderUserId", "senderDeviceId", "recipientDeviceId"
ON "E2eeEnvelope"
FOR EACH ROW EXECUTE FUNCTION "orrbit_require_eligible_envelope_devices"();
