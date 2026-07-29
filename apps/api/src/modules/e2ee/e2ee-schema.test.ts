import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";

const schemaPath = fileURLToPath(
  new URL("../../../prisma/schema.prisma", import.meta.url),
);
const migrationPath = fileURLToPath(
  new URL(
    "../../../prisma/migrations/20260729120000_e2ee_foundation/migration.sql",
    import.meta.url,
  ),
);
const envelopeMigrationPath = fileURLToPath(
  new URL(
    "../../../prisma/migrations/20260729123000_e2ee_envelope_device_constraints/migration.sql",
    import.meta.url,
  ),
);
const validationMigrationPath = fileURLToPath(
  new URL(
    "../../../prisma/migrations/20260729124000_validate_e2ee_foundation_constraints/migration.sql",
    import.meta.url,
  ),
);

test("server schema separates sessions, public device records, and immutable modes", async () => {
  const [schema, migration, envelopeMigration, validationMigration] =
    await Promise.all([
      readFile(schemaPath, "utf8"),
      readFile(migrationPath, "utf8"),
      readFile(envelopeMigrationPath, "utf8"),
      readFile(validationMigrationPath, "utf8"),
    ]);
  const deviceModel = schema.match(
    /model CryptographicDevice \{([\s\S]*?)\n\}/,
  )?.[1];
  assert.ok(deviceModel);
  assert.doesNotMatch(deviceModel, /\b(private|secret|recovery)\w*\s+/i);
  assert.match(deviceModel, /createdFromSessionId\s+String\?/);
  assert.match(
    migration,
    /DEFAULT 'SERVER_ENCRYPTED'[\s\S]*participantKey_securityMode_key/,
  );
  assert.match(migration, /DmConversation_security_mode_immutable/);
  assert.match(migration, /DmMessage_server_mode_only/);
  assert.match(migration, /Notification_e2ee_preview_null_check/);
  assert.match(migration, /CryptographicDeviceDirectoryEvent_append_only/);
  assert.match(envelopeMigration, /E2eeEnvelope_recipientDeviceId_fkey/);
  assert.match(envelopeMigration, /E2eeEnvelope_eligible_devices_only/);
  assert.match(
    envelopeMigration,
    /senderDeviceId_recipientDeviceId_clientMessageId_key/,
  );
  assert.match(
    validationMigration,
    /VALIDATE CONSTRAINT "DmConversation_e2ee_direct_only_check"/,
  );
});
