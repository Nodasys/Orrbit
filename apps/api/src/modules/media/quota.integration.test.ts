import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { assertDestructiveTestDatabase } from "../../tests/destructive-test-database.js";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (!testDatabaseUrl) throw new Error("TEST_DATABASE_URL is required");
assertDestructiveTestDatabase(testDatabaseUrl);
process.env.DATABASE_URL = testDatabaseUrl;

let prisma: typeof import("../../lib/prisma.js").prisma;
let reserveUploadQuota: typeof import("./quota.service.js").reserveUploadQuota;
let finalizeUploadQuota: typeof import("./quota.service.js").finalizeUploadQuota;

before(async () => {
  ({ prisma } = await import("../../lib/prisma.js"));
  ({ reserveUploadQuota, finalizeUploadQuota } = await import("./quota.service.js"));
  await prisma.mediaQuotaUsage.deleteMany();
  await prisma.mediaStorageSettings.deleteMany();
  await prisma.mediaStorageSettings.create({
    data: {
      maxUserStorageBytes: 100n,
      maxServerStorageBytes: 1_000n,
      maxTemporaryBytes: 1_000n,
      maxUserDailyUploadBytes: 1_000n,
      maxWorkspaceDailyUploadBytes: 1_000n,
    },
  });
});

after(async () => {
  await prisma.mediaQuotaUsage.deleteMany();
  await prisma.mediaStorageSettings.deleteMany();
  await prisma.$disconnect();
});

describe("atomic media quota reservations", () => {
  it("allows only one parallel reservation that fits the remaining quota", async () => {
    const userId = randomUUID();
    const attempts = await Promise.allSettled(
      [0, 1].map(() =>
        prisma.$transaction((tx) => reserveUploadQuota(tx, userId, null, 80n)),
      ),
    );
    assert.equal(attempts.filter((attempt) => attempt.status === "fulfilled").length, 1);
    assert.equal(attempts.filter((attempt) => attempt.status === "rejected").length, 1);

    const usage = await prisma.mediaQuotaUsage.findUniqueOrThrow({
      where: { scopeType_scopeId: { scopeType: "user", scopeId: userId } },
    });
    assert.equal(usage.reservedBytes, 80n);
    assert.equal(usage.uploadWindowBytes, 80n);

    await prisma.$transaction((tx) =>
      finalizeUploadQuota(
        tx,
        { uploaderId: userId, workspaceId: null, reservedSizeBytes: 80n },
        80n,
      ),
    );
    const finalized = await prisma.mediaQuotaUsage.findUniqueOrThrow({
      where: { scopeType_scopeId: { scopeType: "user", scopeId: userId } },
    });
    assert.equal(finalized.reservedBytes, 0n);
    assert.equal(finalized.storedBytes, 80n);
  });
});
