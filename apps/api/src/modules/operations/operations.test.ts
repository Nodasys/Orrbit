import assert from "node:assert/strict";
import { test } from "node:test";
import { increment, renderPrometheus } from "../../lib/metrics.js";
import {
  type BackupManifest,
  hasSufficientDiskSpace,
  isValidBackupManifest,
  operationLockIsStale,
  retentionKeepIds,
} from "./backup.service.js";
import { alertNotificationTransition } from "./operations.service.js";

function backup(id: string, createdAt: string, protect = false): BackupManifest {
  return {
    backupId: id,
    createdAt,
    backendVersion: "0.1.0",
    databaseSchemaVersion: "test",
    storageSchemaVersion: 1,
    kind: protect ? "manual" : "scheduled",
    protected: protect,
    state: "complete",
    components: [],
    encryption: { cipher: "aes-256-cbc", kdf: "pbkdf2", iterations: 200000 },
    validation: { result: "passed", verifiedAt: createdAt },
    compatibleRestore: { postgresMajor: 16, minimumBackendVersion: "0.1.0" },
    archiveSizeBytes: 1,
    archiveSha256: "a".repeat(64),
    remoteCopiedAt: null,
  };
}

test("retention preserves protected backups and at least the newest valid backup", () => {
  const keep = retentionKeepIds(
    [
      backup("old-protected", "2026-01-01T00:00:00.000Z", true),
      backup("older", "2026-06-01T00:00:00.000Z"),
      backup("newest", "2026-07-28T00:00:00.000Z"),
    ],
    { daily: 1, weekly: 1, monthly: 1 },
  );
  assert.ok(keep.has("old-protected"));
  assert.ok(keep.has("newest"));
});

test("partial or failed manifests never become valid backups", () => {
  const valid = backup("valid", "2026-07-28T00:00:00.000Z");
  valid.components = [
    { name: "database.dump", file: "database.dump", sizeBytes: 1, sha256: "b".repeat(64) },
  ];
  assert.equal(isValidBackupManifest(valid), true);
  assert.equal(isValidBackupManifest({ ...valid, state: "incomplete" }), false);
  assert.equal(isValidBackupManifest({ ...valid, validation: { result: "failed" } }), false);
  assert.equal(isValidBackupManifest({ ...valid, archiveSha256: "bad" }), false);
});

test("metrics discard sensitive and unbounded labels", () => {
  const secret = "user-11111111-1111-4111-8111-111111111111";
  increment("orrbit_test_total", { userId: secret, messageId: secret, route: "/fixed" });
  const output = renderPrometheus();
  assert.match(output, /orrbit_test_total\{route="\/fixed"\} 1/);
  assert.doesNotMatch(output, /11111111/);
});

test("disk-full checks fail closed with a clear capacity decision", () => {
  assert.equal(hasSufficientDiskSpace(99, 100), false);
  assert.equal(hasSufficientDiskSpace(100, 100), true);
});

test("only an operation lock older than the supported recovery window is reclaimed", () => {
  const now = Date.parse("2026-07-28T12:00:00.000Z");
  assert.equal(operationLockIsStale("2026-07-27T12:00:01.000Z", now), false);
  assert.equal(operationLockIsStale("2026-07-27T11:59:59.000Z", now), true);
  assert.equal(operationLockIsStale("invalid", now), false);
});

test("alerts deduplicate, respect cooldown, and emit recovery transitions", () => {
  const now = new Date("2026-07-28T12:00:00.000Z");
  assert.equal(alertNotificationTransition(null, true, "warning", now, 60), "active");
  const existing = {
    status: "active",
    severity: "warning",
    lastNotifiedAt: new Date("2026-07-28T11:30:00.000Z"),
  };
  assert.equal(alertNotificationTransition(existing, true, "warning", now, 60), null);
  assert.equal(alertNotificationTransition(existing, true, "critical", now, 60), null);
  existing.lastNotifiedAt = new Date("2026-07-28T10:00:00.000Z");
  assert.equal(alertNotificationTransition(existing, true, "critical", now, 60), "active");
  assert.equal(alertNotificationTransition(existing, false, "warning", now, 60), "recovered");
});
