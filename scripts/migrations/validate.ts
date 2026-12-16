import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";
import { config as loadEnv } from "dotenv";
import {
  decryptMessageContent,
  toEncryptedMessageFields,
} from "../../apps/api/src/lib/message-crypto.js";

const root = resolve(fileURLToPath(new URL("../..", import.meta.url)));
loadEnv({ path: join(root, ".env") });

const sourceUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
assert(sourceUrl, "TEST_DATABASE_URL or DATABASE_URL is required");
const parsedUrl = new URL(sourceUrl);
assert(
  ["127.0.0.1", "localhost", "::1"].includes(parsedUrl.hostname),
  "Migration validation only creates disposable databases on localhost",
);

const suffix = `${process.pid}_${Date.now()}`.replace(/\D/gu, "");
const databaseNames = {
  fresh: `orrbit_migration_fresh_${suffix}`,
  upgrade: `orrbit_migration_upgrade_${suffix}`,
  failure: `orrbit_migration_failure_${suffix}`,
};
for (const name of Object.values(databaseNames)) {
  assert(/^[a-z0-9_]+$/u.test(name));
}

const adminUrl = new URL(sourceUrl);
adminUrl.pathname = "/postgres";
adminUrl.search = "";
const admin = new PrismaClient({ datasources: { db: { url: adminUrl.toString() } } });
const tempRoot = mkdtempSync(join(tmpdir(), "orrbit-migrations-"));
const prismaCli = join(root, "node_modules", "prisma", "build", "index.js");
const migrationsRoot = join(root, "apps", "api", "prisma", "migrations");
const migrationNames = readdirSync(migrationsRoot, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();
const foundationIndex = migrationNames.indexOf("20260729120000_e2ee_foundation");
assert.equal(migrationNames.at(-1), "20261006120000_workspace_outgoing_webhooks");
assert(foundationIndex > 0, "E2EE foundation migration is missing");
assert(
  migrationNames.includes("20260803132000_voice_video_foundation"),
  "Voice/video foundation migration is missing",
);

const channelEncrypted = toEncryptedMessageFields("legacy workspace message");
const dmEncrypted = toEncryptedMessageFields("legacy direct message");
const replyEncrypted = toEncryptedMessageFields("legacy direct reply");

function databaseUrl(name: string): string {
  const url = new URL(sourceUrl);
  url.pathname = `/${name}`;
  url.searchParams.set("schema", "public");
  return url.toString();
}

async function createDatabase(name: string): Promise<void> {
  await admin.$executeRawUnsafe(`CREATE DATABASE "${name}"`);
}

async function dropDatabase(name: string): Promise<void> {
  await admin.$executeRawUnsafe(
    `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${name}' AND pid <> pg_backend_pid()`,
  );
  await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}"`);
}

function prepareSchema(label: string, names: string[]): string {
  const directory = join(tempRoot, label);
  const migrations = join(directory, "migrations");
  mkdirSync(migrations, { recursive: true });
  cpSync(join(root, "apps", "api", "prisma", "schema.prisma"), join(directory, "schema.prisma"));
  cpSync(join(migrationsRoot, "migration_lock.toml"), join(migrations, "migration_lock.toml"));
  for (const name of names) {
    cpSync(join(migrationsRoot, name), join(migrations, name), { recursive: true });
  }
  return join(directory, "schema.prisma");
}

function addMigrations(schemaPath: string, names: string[]): void {
  const migrations = join(resolve(schemaPath, ".."), "migrations");
  for (const name of names) {
    const destination = join(migrations, name);
    if (!readdirSync(migrations).includes(name)) {
      cpSync(join(migrationsRoot, name), destination, { recursive: true });
    }
  }
}

function runPrisma(
  args: string[],
  url: string,
  expectedStatus = 0,
  input?: string,
): ReturnType<typeof spawnSync> {
  const result = spawnSync(process.execPath, [prismaCli, ...args], {
    cwd: root,
    env: { ...process.env, DATABASE_URL: url, TEST_DATABASE_URL: url },
    input,
    encoding: "utf8",
    stdio: input === undefined ? "pipe" : ["pipe", "pipe", "pipe"],
  });
  if (result.status !== expectedStatus) {
    throw new Error(
      `prisma ${args.join(" ")} exited ${result.status}\n${result.stdout ?? ""}\n${result.stderr ?? ""}`,
    );
  }
  return result;
}

function deploy(schemaPath: string, url: string, expectedStatus = 0): void {
  const result = runPrisma(["migrate", "deploy", "--schema", schemaPath], url, expectedStatus);
  if (expectedStatus === 0) process.stdout.write(result.stdout ?? "");
}

function executeSql(schemaPath: string, url: string, sql: string): void {
  runPrisma(["db", "execute", "--schema", schemaPath, "--stdin"], url, 0, sql);
}

function runApiSmoke(url: string): void {
  execFileSync(
    process.execPath,
    ["--import", "tsx", join(root, "scripts", "migrations", "api-smoke.ts")],
    {
      cwd: root,
      env: {
        ...process.env,
        NODE_ENV: "test",
        DATABASE_URL: url,
        TEST_DATABASE_URL: url,
        REDIS_URL: process.env.REDIS_URL ?? "redis://127.0.0.1:6379",
      },
      stdio: "inherit",
    },
  );
}

async function assertFoundationSchema(client: PrismaClient): Promise<void> {
  const migrations = await client.$queryRaw<Array<{ count: bigint }>>`
    SELECT count(*)::bigint AS count FROM "_prisma_migrations" WHERE finished_at IS NOT NULL
  `;
  assert.equal(Number(migrations[0]?.count), migrationNames.length);

  const constraints = await client.$queryRaw<Array<{ name: string }>>`
    SELECT conname AS name FROM pg_constraint
    WHERE conname IN (
      'DmConversation_e2ee_direct_only_check',
      'DmConversation_direct_participant_key_check',
      'Notification_e2ee_preview_null_check',
      'E2eeEnvelope_recipientDeviceId_fkey'
    )
  `;
  assert.equal(constraints.length, 4);

  const triggers = await client.$queryRaw<Array<{ name: string }>>`
    SELECT tgname AS name FROM pg_trigger
    WHERE NOT tgisinternal AND tgname IN (
      'DmConversation_security_mode_immutable',
      'DmMessage_server_mode_only',
      'DmDraft_server_mode_only',
      'MediaAttachment_server_mode_only',
      'E2eeEnvelope_e2ee_mode_only',
      'E2eeEnvelope_eligible_devices_only'
    )
  `;
  assert.equal(triggers.length, 6);

  const indexes = await client.$queryRaw<Array<{ indexname: string }>>`
    SELECT indexname FROM pg_indexes
    WHERE indexname IN (
      'DmConversation_participantKey_securityMode_key',
      'E2eeEnvelope_senderDeviceId_recipientDeviceId_clientMessageId_key'
    )
  `;
  assert.equal(indexes.length, 2);

  const voice = await client.$queryRaw<Array<{ voiceTables: bigint; stableFlags: bigint }>>`
    SELECT
      (SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('VoiceCall','VoiceCallParticipant','VoiceModerationState','ChannelCategory')) AS "voiceTables",
      (SELECT count(*) FROM "FeatureFlag" WHERE "id" IN ('voiceCalls','videoCalls') AND "defaultValue" = true) AS "stableFlags"
  `;
  assert.equal(Number(voice[0]?.voiceTables), 4);
  assert.equal(Number(voice[0]?.stableFlags), 2);

  const dmVersion = await client.$queryRaw<Array<{ column_default: string | null }>>`
    SELECT column_default
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'DmMessage' AND column_name = 'version'
  `;
  assert.equal(dmVersion.length, 1);
  assert.match(String(dmVersion[0]?.column_default ?? ""), /1/);
}

function sqlValue(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

const ids = {
  alice: "00000000-0000-4000-8000-000000000001",
  bob: "00000000-0000-4000-8000-000000000002",
  session: "00000000-0000-4000-8000-000000000003",
  workspace: "00000000-0000-4000-8000-000000000004",
  workspaceMemberAlice: "00000000-0000-4000-8000-000000000005",
  workspaceMemberBob: "00000000-0000-4000-8000-000000000006",
  channel: "00000000-0000-4000-8000-000000000007",
  channelMember: "00000000-0000-4000-8000-000000000008",
  channelMessage: "00000000-0000-4000-8000-000000000009",
  channelRevision: "00000000-0000-4000-8000-000000000010",
  channelReaction: "00000000-0000-4000-8000-000000000011",
  dm: "00000000-0000-4000-8000-000000000012",
  dmMemberAlice: "00000000-0000-4000-8000-000000000013",
  dmMemberBob: "00000000-0000-4000-8000-000000000014",
  dmMessage: "00000000-0000-4000-8000-000000000015",
  dmReply: "00000000-0000-4000-8000-000000000016",
  dmRevision: "00000000-0000-4000-8000-000000000017",
  dmReaction: "00000000-0000-4000-8000-000000000018",
  dmDraft: "00000000-0000-4000-8000-000000000019",
  syncScope: "00000000-0000-4000-8000-000000000020",
  syncCursor: "00000000-0000-4000-8000-000000000021",
  notification: "00000000-0000-4000-8000-000000000022",
  media: "00000000-0000-4000-8000-000000000023",
};
const participantKey = [ids.alice, ids.bob].sort().join(":");

const fixtureSql = `
INSERT INTO "User" ("id","email","username","usernameNormalized","passwordHash","updatedAt")
VALUES
  ('${ids.alice}','alice@example.test','alice','alice','fixture',CURRENT_TIMESTAMP),
  ('${ids.bob}','bob@example.test','bob','bob','fixture',CURRENT_TIMESTAMP);
INSERT INTO "UserSession" ("id","userId","name","updatedAt")
VALUES ('${ids.session}','${ids.alice}','legacy-session',CURRENT_TIMESTAMP);
INSERT INTO "Workspace" ("id","name","slug","ownerId","updatedAt")
VALUES ('${ids.workspace}','Legacy workspace','legacy-workspace','${ids.alice}',CURRENT_TIMESTAMP);
INSERT INTO "WorkspaceMember" ("id","workspaceId","userId","role","updatedAt")
VALUES
  ('${ids.workspaceMemberAlice}','${ids.workspace}','${ids.alice}','owner',CURRENT_TIMESTAMP),
  ('${ids.workspaceMemberBob}','${ids.workspace}','${ids.bob}','member',CURRENT_TIMESTAMP);
INSERT INTO "Channel" ("id","workspaceId","name","createdById","updatedAt")
VALUES ('${ids.channel}','${ids.workspace}','general','${ids.alice}',CURRENT_TIMESTAMP);
INSERT INTO "ChannelMember" ("id","channelId","userId")
VALUES ('${ids.channelMember}','${ids.channel}','${ids.bob}');
INSERT INTO "Message"
  ("id","channelId","authorId","encryptedContent","contentIv","contentAuthTag","encryptionKeyVersion","updatedAt")
VALUES (
  '${ids.channelMessage}','${ids.channel}','${ids.alice}',
  ${sqlValue(channelEncrypted.encryptedContent)},${sqlValue(channelEncrypted.contentIv)},
  ${sqlValue(channelEncrypted.contentAuthTag)},${channelEncrypted.encryptionKeyVersion},CURRENT_TIMESTAMP
);
INSERT INTO "MessageRevision"
  ("id","messageId","revisionNumber","editorId","encryptedContent","contentIv","contentAuthTag","encryptionKeyVersion")
VALUES (
  '${ids.channelRevision}','${ids.channelMessage}',1,'${ids.alice}',
  ${sqlValue(channelEncrypted.encryptedContent)},${sqlValue(channelEncrypted.contentIv)},
  ${sqlValue(channelEncrypted.contentAuthTag)},${channelEncrypted.encryptionKeyVersion}
);
INSERT INTO "MessageReaction" ("id","messageId","userId","emoji","emojiUnified")
VALUES ('${ids.channelReaction}','${ids.channelMessage}','${ids.bob}','👍','1f44d');
INSERT INTO "DmConversation" ("id","type","participantKey","ownerId","updatedAt")
VALUES ('${ids.dm}','DIRECT',${sqlValue(participantKey)},'${ids.alice}',CURRENT_TIMESTAMP);
INSERT INTO "DmMember" ("id","conversationId","userId","role","acceptedAt","updatedAt")
VALUES
  ('${ids.dmMemberAlice}','${ids.dm}','${ids.alice}','OWNER',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP),
  ('${ids.dmMemberBob}','${ids.dm}','${ids.bob}','MEMBER',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP);
INSERT INTO "DmMessage"
  ("id","conversationId","senderId","encryptedContent","contentIv","contentAuthTag","encryptionKeyVersion","searchText","sequence","updatedAt")
VALUES (
  '${ids.dmMessage}','${ids.dm}','${ids.alice}',
  ${sqlValue(dmEncrypted.encryptedContent)},${sqlValue(dmEncrypted.contentIv)},
  ${sqlValue(dmEncrypted.contentAuthTag)},${dmEncrypted.encryptionKeyVersion},
  'legacy direct message',1,CURRENT_TIMESTAMP
);
INSERT INTO "DmMessage"
  ("id","conversationId","senderId","encryptedContent","contentIv","contentAuthTag","encryptionKeyVersion","searchText","replyToMessageId","sequence","updatedAt")
VALUES (
  '${ids.dmReply}','${ids.dm}','${ids.bob}',
  ${sqlValue(replyEncrypted.encryptedContent)},${sqlValue(replyEncrypted.contentIv)},
  ${sqlValue(replyEncrypted.contentAuthTag)},${replyEncrypted.encryptionKeyVersion},
  'legacy direct reply','${ids.dmMessage}',2,CURRENT_TIMESTAMP
);
INSERT INTO "DmMessageRevision"
  ("id","messageId","revisionNumber","editorId","encryptedContent","contentIv","contentAuthTag","encryptionKeyVersion","searchTextPrevious")
VALUES (
  '${ids.dmRevision}','${ids.dmMessage}',1,'${ids.alice}',
  ${sqlValue(dmEncrypted.encryptedContent)},${sqlValue(dmEncrypted.contentIv)},
  ${sqlValue(dmEncrypted.contentAuthTag)},${dmEncrypted.encryptionKeyVersion},'legacy direct message'
);
INSERT INTO "DmMessageReaction" ("id","messageId","userId","emoji","emojiUnified")
VALUES ('${ids.dmReaction}','${ids.dmMessage}','${ids.bob}','👍','1f44d');
INSERT INTO "DmDraft" ("id","userId","conversationId","content","updatedAt")
VALUES ('${ids.dmDraft}','${ids.alice}','${ids.dm}','legacy draft',CURRENT_TIMESTAMP);
INSERT INTO "SyncScope" ("id","kind","scopeId","nextSequence","updatedAt")
VALUES ('${ids.syncScope}','user','${ids.bob}',2,CURRENT_TIMESTAMP);
INSERT INTO "SyncCursor" ("id","userId","deviceId","syncScopeId","sequence","updatedAt")
VALUES ('${ids.syncCursor}','${ids.bob}','legacy-device','${ids.syncScope}',2,CURRENT_TIMESTAMP);
INSERT INTO "Notification"
  ("id","userId","type","conversationId","messageId","actorUserId","titleKey","preview","deduplicationKey","updatedAt")
VALUES (
  '${ids.notification}','${ids.bob}','dm_message','${ids.dm}','${ids.dmMessage}','${ids.alice}',
  'notification.dm_message','legacy direct message','legacy-dm-notification',CURRENT_TIMESTAMP
);
INSERT INTO "MediaAttachment"
  ("id","publicId","uploaderId","dmConversationId","originalFilename","sanitizedFilename",
   "detectedMimeType","mediaCategory","fileExtension","originalSizeBytes","checksumSha256","updatedAt")
VALUES (
  '${ids.media}','legacy-media','${ids.alice}','${ids.dm}','legacy.txt','legacy.txt',
  'text/plain','document','txt',21,'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',CURRENT_TIMESTAMP
);
`;

async function validateFresh(): Promise<void> {
  const url = databaseUrl(databaseNames.fresh);
  await createDatabase(databaseNames.fresh);
  const schema = prepareSchema("fresh", migrationNames);
  deploy(schema, url);
  const client = new PrismaClient({ datasources: { db: { url } } });
  try {
    await assertFoundationSchema(client);
  } finally {
    await client.$disconnect();
  }
  runApiSmoke(url);
  console.log(
    `Fresh database: ${migrationNames.length} migrations, constraints, indexes, seed-compatible API startup passed.`,
  );
}

async function validateUpgrade(): Promise<void> {
  const url = databaseUrl(databaseNames.upgrade);
  await createDatabase(databaseNames.upgrade);
  const beforeFoundation = migrationNames.slice(0, foundationIndex);
  const foundation = migrationNames.slice(foundationIndex);
  const schema = prepareSchema("upgrade", beforeFoundation);
  deploy(schema, url);
  executeSql(schema, url, fixtureSql);
  addMigrations(schema, foundation);
  deploy(schema, url);

  const client = new PrismaClient({ datasources: { db: { url } } });
  try {
    await assertFoundationSchema(client);
    const conversations = await client.$queryRaw<
      Array<{ securityMode: string; successorOfId: string | null }>
    >`SELECT "securityMode"::text, "successorOfId" FROM "DmConversation"`;
    assert.deepEqual(conversations, [{ securityMode: "SERVER_ENCRYPTED", successorOfId: null }]);

    const retained = await client.$queryRaw<
      Array<{
        encryptedContent: string;
        contentIv: string;
        contentAuthTag: string;
        encryptionKeyVersion: number;
        searchText: string | null;
      }>
    >`SELECT "encryptedContent","contentIv","contentAuthTag","encryptionKeyVersion","searchText"
      FROM "DmMessage" WHERE "id" = ${ids.dmMessage}::uuid`;
    assert.equal(decryptMessageContent(retained[0]!), "legacy direct message");
    assert.equal(retained[0]?.searchText, "legacy direct message");

    const versions = await client.$queryRaw<Array<{ id: string; version: number }>>`
      SELECT "id"::text AS id, "version" FROM "DmMessage" ORDER BY "sequence"
    `;
    assert.equal(versions.length, 2);
    assert.ok(versions.every((row) => row.version === 1));

    const counts = await client.$queryRaw<
      Array<{
        workspaces: bigint;
        channels: bigint;
        channelMessages: bigint;
        dmMessages: bigint;
        dmRevisions: bigint;
        dmReactions: bigint;
        dmDrafts: bigint;
        syncCursors: bigint;
        notifications: bigint;
        media: bigint;
        cryptoDevices: bigint;
        envelopes: bigint;
      }>
    >`
      SELECT
        (SELECT count(*) FROM "Workspace") AS workspaces,
        (SELECT count(*) FROM "Channel") AS channels,
        (SELECT count(*) FROM "Message") AS "channelMessages",
        (SELECT count(*) FROM "DmMessage") AS "dmMessages",
        (SELECT count(*) FROM "DmMessageRevision") AS "dmRevisions",
        (SELECT count(*) FROM "DmMessageReaction") AS "dmReactions",
        (SELECT count(*) FROM "DmDraft") AS "dmDrafts",
        (SELECT count(*) FROM "SyncCursor") AS "syncCursors",
        (SELECT count(*) FROM "Notification" WHERE "preview" = 'legacy direct message') AS notifications,
        (SELECT count(*) FROM "MediaAttachment" WHERE "publicId" = 'legacy-media') AS media,
        (SELECT count(*) FROM "CryptographicDevice") AS "cryptoDevices",
        (SELECT count(*) FROM "E2eeEnvelope") AS envelopes
    `;
    const row = counts[0]!;
    assert.deepEqual(
      Object.fromEntries(Object.entries(row).map(([key, value]) => [key, Number(value)])),
      {
        workspaces: 1,
        channels: 1,
        channelMessages: 1,
        dmMessages: 2,
        dmRevisions: 1,
        dmReactions: 1,
        dmDrafts: 1,
        syncCursors: 1,
        notifications: 1,
        media: 1,
        cryptoDevices: 0,
        envelopes: 0,
      },
    );
    const channelKinds = await client.$queryRaw<Array<{ kind: string }>>`
      SELECT "kind"::text FROM "Channel" WHERE "id" = ${ids.channel}::uuid
    `;
    assert.deepEqual(channelKinds, [{ kind: "TEXT" }]);
  } finally {
    await client.$disconnect();
  }
  runApiSmoke(url);
  console.log(
    "Pre-foundation upgrade: legacy workspace, DM, derivatives, media, and sync data retained.",
  );
}

async function validateFailureRecovery(): Promise<void> {
  const url = databaseUrl(databaseNames.failure);
  await createDatabase(databaseNames.failure);
  const beforeFoundation = migrationNames.slice(0, foundationIndex);
  const foundation = migrationNames.slice(foundationIndex);
  const schema = prepareSchema("failure", beforeFoundation);
  deploy(schema, url);
  executeSql(
    schema,
    url,
    `
      INSERT INTO "User" ("id","email","username","usernameNormalized","passwordHash","updatedAt")
      VALUES ('${ids.alice}','failure@example.test','failure','failure','fixture',CURRENT_TIMESTAMP);
      INSERT INTO "DmConversation" ("id","type","participantKey","ownerId","updatedAt")
      VALUES ('${ids.dm}','DIRECT',NULL,'${ids.alice}',CURRENT_TIMESTAMP);
    `,
  );
  addMigrations(schema, foundation);
  const failed = runPrisma(["migrate", "deploy", "--schema", schema], url, 1);
  assert.match(`${failed.stdout}\n${failed.stderr}`, /P3018|direct_participant_key|failed/iu);

  const client = new PrismaClient({ datasources: { db: { url } } });
  let failedMigration = "";
  try {
    const retained = await client.$queryRaw<Array<{ count: bigint }>>`
      SELECT count(*)::bigint AS count FROM "DmConversation" WHERE "id" = ${ids.dm}::uuid
    `;
    assert.equal(Number(retained[0]?.count), 1);
    const failedRows = await client.$queryRaw<Array<{ migration_name: string }>>`
      SELECT migration_name
      FROM "_prisma_migrations"
      WHERE finished_at IS NULL AND rolled_back_at IS NULL
      ORDER BY started_at DESC
      LIMIT 1
    `;
    failedMigration = failedRows[0]?.migration_name ?? "";
    assert(failedMigration, "Expected Prisma to record the failed migration");
    await client.$executeRawUnsafe(
      `UPDATE "DmConversation" SET "participantKey" = '${ids.alice}:recovered' WHERE "id" = '${ids.dm}'`,
    );
  } finally {
    await client.$disconnect();
  }

  runPrisma(["migrate", "resolve", "--rolled-back", failedMigration, "--schema", schema], url);
  deploy(schema, url);
  const recovered = new PrismaClient({ datasources: { db: { url } } });
  try {
    await assertFoundationSchema(recovered);
  } finally {
    await recovered.$disconnect();
  }
  console.log(
    "Constraint failure: visible, data retained, explicit repair and migration retry passed.",
  );
}

async function main(): Promise<void> {
  try {
    await validateFresh();
    await validateUpgrade();
    await validateFailureRecovery();
    console.log("Migration validation passed.");
  } finally {
    for (const name of Object.values(databaseNames).reverse()) {
      await dropDatabase(name).catch(() => undefined);
    }
    await admin.$disconnect();
    rmSync(tempRoot, { recursive: true, force: true });
  }
}

void main();
