CREATE TYPE "ConversationSecurityMode" AS ENUM (
  'SERVER_ENCRYPTED',
  'END_TO_END_ENCRYPTED'
);

CREATE TYPE "CryptographicDeviceState" AS ENUM (
  'INCOMPLETE',
  'REGISTERED',
  'PENDING_APPROVAL',
  'APPROVED',
  'REVOKED',
  'UNSUPPORTED'
);

ALTER TABLE "User"
  ADD COLUMN "cryptographicDeviceDirectoryVersion" BIGINT NOT NULL DEFAULT 0;

ALTER TABLE "DmConversation"
  ADD COLUMN "securityMode" "ConversationSecurityMode" NOT NULL DEFAULT 'SERVER_ENCRYPTED',
  ADD COLUMN "successorOfId" UUID;

DROP INDEX IF EXISTS "DmConversation_participantKey_key";
CREATE UNIQUE INDEX "DmConversation_participantKey_securityMode_key"
  ON "DmConversation"("participantKey", "securityMode");
CREATE INDEX "DmConversation_successorOfId_idx"
  ON "DmConversation"("successorOfId");
ALTER TABLE "DmConversation"
  ADD CONSTRAINT "DmConversation_successorOfId_fkey"
  FOREIGN KEY ("successorOfId") REFERENCES "DmConversation"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "DmConversation"
  ADD CONSTRAINT "DmConversation_e2ee_direct_only_check"
  CHECK ("securityMode" <> 'END_TO_END_ENCRYPTED' OR "type" = 'DIRECT')
  NOT VALID;
ALTER TABLE "DmConversation"
  ADD CONSTRAINT "DmConversation_direct_participant_key_check"
  CHECK ("type" <> 'DIRECT' OR "participantKey" IS NOT NULL)
  NOT VALID;

ALTER TABLE "Notification"
  ADD COLUMN "conversationSecurityMode" "ConversationSecurityMode";
ALTER TABLE "Notification"
  ADD CONSTRAINT "Notification_e2ee_preview_null_check"
  CHECK (
    "conversationSecurityMode" IS DISTINCT FROM 'END_TO_END_ENCRYPTED'
    OR "preview" IS NULL
  );

CREATE TABLE "CryptographicDevice" (
  "id" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "createdFromSessionId" UUID,
  "displayName" TEXT NOT NULL,
  "platform" TEXT NOT NULL,
  "state" "CryptographicDeviceState" NOT NULL DEFAULT 'INCOMPLETE',
  "protocolSuite" TEXT,
  "protocolPublicBlob" BYTEA,
  "directoryVersion" BIGINT NOT NULL,
  "publicMaterialUpdatedAt" TIMESTAMP(3),
  "approvedAt" TIMESTAMP(3),
  "revokedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CryptographicDevice_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CryptographicDevice_userId_state_idx"
  ON "CryptographicDevice"("userId", "state");
CREATE INDEX "CryptographicDevice_userId_directoryVersion_idx"
  ON "CryptographicDevice"("userId", "directoryVersion");
CREATE INDEX "CryptographicDevice_createdFromSessionId_idx"
  ON "CryptographicDevice"("createdFromSessionId");
ALTER TABLE "CryptographicDevice"
  ADD CONSTRAINT "CryptographicDevice_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CryptographicDevice"
  ADD CONSTRAINT "CryptographicDevice_createdFromSessionId_fkey"
  FOREIGN KEY ("createdFromSessionId") REFERENCES "UserSession"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CryptographicDevice"
  ADD CONSTRAINT "CryptographicDevice_revocation_state_check"
  CHECK (
    ("state" = 'REVOKED' AND "revokedAt" IS NOT NULL)
    OR ("state" <> 'REVOKED' AND "revokedAt" IS NULL)
  );
ALTER TABLE "CryptographicDevice"
  ADD CONSTRAINT "CryptographicDevice_approval_state_check"
  CHECK (
    ("state" = 'APPROVED' AND "approvedAt" IS NOT NULL)
    OR "state" <> 'APPROVED'
  );

CREATE TABLE "CryptographicDeviceDirectoryEvent" (
  "id" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "deviceId" UUID,
  "version" BIGINT NOT NULL,
  "action" TEXT NOT NULL,
  "metadata" JSONB NOT NULL DEFAULT '{}',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CryptographicDeviceDirectoryEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CryptographicDeviceDirectoryEvent_userId_version_key"
  ON "CryptographicDeviceDirectoryEvent"("userId", "version");
CREATE INDEX "CryptographicDeviceDirectoryEvent_userId_createdAt_idx"
  ON "CryptographicDeviceDirectoryEvent"("userId", "createdAt");
CREATE INDEX "CryptographicDeviceDirectoryEvent_deviceId_idx"
  ON "CryptographicDeviceDirectoryEvent"("deviceId");
ALTER TABLE "CryptographicDeviceDirectoryEvent"
  ADD CONSTRAINT "CryptographicDeviceDirectoryEvent_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CryptographicDeviceDirectoryEvent"
  ADD CONSTRAINT "CryptographicDeviceDirectoryEvent_deviceId_fkey"
  FOREIGN KEY ("deviceId") REFERENCES "CryptographicDevice"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "E2eeEnvelope" (
  "id" UUID NOT NULL,
  "conversationId" UUID NOT NULL,
  "senderUserId" UUID NOT NULL,
  "senderDeviceId" UUID NOT NULL,
  "recipientDeviceId" UUID NOT NULL,
  "protocolId" TEXT NOT NULL,
  "protocolVersion" INTEGER NOT NULL,
  "envelopeFormatVersion" INTEGER NOT NULL,
  "senderDeviceDirectoryVersion" BIGINT NOT NULL,
  "recipientDeviceDirectoryVersion" BIGINT NOT NULL,
  "opaqueEnvelope" BYTEA NOT NULL,
  "clientMessageId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "E2eeEnvelope_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "E2eeEnvelope_nonempty_check"
    CHECK (octet_length("opaqueEnvelope") > 0)
);

CREATE UNIQUE INDEX "E2eeEnvelope_senderDeviceId_clientMessageId_key"
  ON "E2eeEnvelope"("senderDeviceId", "clientMessageId");
CREATE INDEX "E2eeEnvelope_conversationId_createdAt_idx"
  ON "E2eeEnvelope"("conversationId", "createdAt");
CREATE INDEX "E2eeEnvelope_recipientDeviceId_createdAt_idx"
  ON "E2eeEnvelope"("recipientDeviceId", "createdAt");
ALTER TABLE "E2eeEnvelope"
  ADD CONSTRAINT "E2eeEnvelope_conversationId_fkey"
  FOREIGN KEY ("conversationId") REFERENCES "DmConversation"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "E2eeEnvelope"
  ADD CONSTRAINT "E2eeEnvelope_senderUserId_fkey"
  FOREIGN KEY ("senderUserId") REFERENCES "User"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "E2eeEnvelope"
  ADD CONSTRAINT "E2eeEnvelope_senderDeviceId_fkey"
  FOREIGN KEY ("senderDeviceId") REFERENCES "CryptographicDevice"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE OR REPLACE FUNCTION "orrbit_forbid_security_mode_change"()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW."securityMode" IS DISTINCT FROM OLD."securityMode" THEN
    RAISE EXCEPTION 'conversation security mode is immutable'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "DmConversation_security_mode_immutable"
BEFORE UPDATE OF "securityMode" ON "DmConversation"
FOR EACH ROW EXECUTE FUNCTION "orrbit_forbid_security_mode_change"();

CREATE OR REPLACE FUNCTION "orrbit_require_server_encrypted_conversation"()
RETURNS TRIGGER AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "DmConversation"
    WHERE "id" = NEW."conversationId"
      AND "securityMode" <> 'SERVER_ENCRYPTED'
  ) THEN
    RAISE EXCEPTION 'server-readable record forbidden for E2EE conversation'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "DmMessage_server_mode_only"
BEFORE INSERT OR UPDATE OF "conversationId" ON "DmMessage"
FOR EACH ROW EXECUTE FUNCTION "orrbit_require_server_encrypted_conversation"();

CREATE TRIGGER "DmDraft_server_mode_only"
BEFORE INSERT OR UPDATE OF "conversationId" ON "DmDraft"
FOR EACH ROW EXECUTE FUNCTION "orrbit_require_server_encrypted_conversation"();

CREATE OR REPLACE FUNCTION "orrbit_require_server_encrypted_scheduled_dm"()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW."dmConversationId" IS NOT NULL AND EXISTS (
    SELECT 1 FROM "DmConversation"
    WHERE "id" = NEW."dmConversationId"
      AND "securityMode" <> 'SERVER_ENCRYPTED'
  ) THEN
    RAISE EXCEPTION 'server-readable scheduled content forbidden for E2EE conversation'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "ScheduledMessage_server_mode_only"
BEFORE INSERT OR UPDATE OF "dmConversationId" ON "ScheduledMessage"
FOR EACH ROW EXECUTE FUNCTION "orrbit_require_server_encrypted_scheduled_dm"();

CREATE OR REPLACE FUNCTION "orrbit_require_server_encrypted_media"()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW."dmConversationId" IS NOT NULL AND EXISTS (
    SELECT 1 FROM "DmConversation"
    WHERE "id" = NEW."dmConversationId"
      AND "securityMode" <> 'SERVER_ENCRYPTED'
  ) THEN
    RAISE EXCEPTION 'server-readable media derivatives forbidden for E2EE conversation'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "MediaAttachment_server_mode_only"
BEFORE INSERT OR UPDATE OF "dmConversationId" ON "MediaAttachment"
FOR EACH ROW EXECUTE FUNCTION "orrbit_require_server_encrypted_media"();

CREATE OR REPLACE FUNCTION "orrbit_require_e2ee_conversation"()
RETURNS TRIGGER AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "DmConversation"
    WHERE "id" = NEW."conversationId"
      AND "securityMode" = 'END_TO_END_ENCRYPTED'
      AND "type" = 'DIRECT'
  ) THEN
    RAISE EXCEPTION 'opaque envelope requires an E2EE direct conversation'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "E2eeEnvelope_e2ee_mode_only"
BEFORE INSERT OR UPDATE OF "conversationId" ON "E2eeEnvelope"
FOR EACH ROW EXECUTE FUNCTION "orrbit_require_e2ee_conversation"();

CREATE OR REPLACE FUNCTION "orrbit_forbid_directory_event_update"()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'cryptographic device directory events are append-only'
    USING ERRCODE = '23514';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "CryptographicDeviceDirectoryEvent_append_only"
BEFORE UPDATE ON "CryptographicDeviceDirectoryEvent"
FOR EACH ROW EXECUTE FUNCTION "orrbit_forbid_directory_event_update"();

INSERT INTO "FeatureFlag"
  ("id", "description", "owner", "defaultValue", "safeFallback", "scope", "rules", "requiredCapabilities", "updatedAt")
VALUES
  ('e2eeFoundationEnabled', 'Expose non-cryptographic E2EE foundation diagnostics', 'security', true, false, 'global', '[]', '["e2ee_foundation_v1"]', CURRENT_TIMESTAMP),
  ('e2eeProtocolSpikeEnabled', 'Reserved for isolated non-shipping protocol experiments', 'security', false, false, 'global', '[]', '[]', CURRENT_TIMESTAMP),
  ('e2eeDirectMessageCreationEnabled', 'Permit creation of E2EE direct-message successors', 'security', false, false, 'global', '[]', '["e2ee_foundation_v1","cryptographic_device_registry_v1","e2ee_protocol_v1","e2ee_envelope_format_v1","cryptographic_device_approval_v1"]', CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;
