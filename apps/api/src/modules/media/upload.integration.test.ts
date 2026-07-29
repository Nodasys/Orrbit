import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { after, before, describe, it } from "node:test";
import type { MultipartFile } from "@fastify/multipart";
import { assertDestructiveTestDatabase } from "../../tests/destructive-test-database.js";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (!testDatabaseUrl) throw new Error("TEST_DATABASE_URL is required");
assertDestructiveTestDatabase(testDatabaseUrl);
process.env.DATABASE_URL = testDatabaseUrl;
const storageRoot = await mkdtemp(join(tmpdir(), "orrbit-upload-integration-"));
process.env.ATTACHMENTS_LOCAL_PATH = storageRoot;
process.env.ATTACHMENTS_TEMP_PATH = join(storageRoot, "temp");
process.env.ATTACHMENTS_STORAGE_DRIVER = process.env.MEDIA_TEST_STORAGE_DRIVER ?? "local";
process.env.ANTIVIRUS_ENABLED = "false";
process.env.MEDIA_INLINE_PROCESSING = "false";

let prisma: typeof import("../../lib/prisma.js").prisma;
let upload: typeof import("./upload.service.js");
let delivery: typeof import("./delivery.service.js");
let disconnectRedis: typeof import("../../lib/redis.js").disconnectRedis;
let uploaderId = "";
let outsiderId = "";
let workspaceId = "";

function multipart(buffer: Buffer): MultipartFile {
  return { file: Readable.from(buffer) } as unknown as MultipartFile;
}

before(async () => {
  ({ prisma } = await import("../../lib/prisma.js"));
  upload = await import("./upload.service.js");
  delivery = await import("./delivery.service.js");
  ({ disconnectRedis } = await import("../../lib/redis.js"));
  await prisma.mediaQuotaUsage.deleteMany();
  await prisma.mediaStorageSettings.deleteMany();
  await prisma.mediaStorageSettings.create({
    data: {
      maxUserStorageBytes: 10_000n,
      maxServerStorageBytes: 10_000n,
      maxTemporaryBytes: 10_000n,
      maxUserDailyUploadBytes: 10_000n,
      maxWorkspaceDailyUploadBytes: 10_000n,
    },
  });
  const suffix = randomUUID();
  const users = await Promise.all(
    ["uploader", "outsider"].map((name) =>
      prisma.user.create({
        data: {
          email: `${name}-${suffix}@test.orrbit.local`,
          username: `${name}_${suffix.replaceAll("-", "").slice(0, 12)}`,
          usernameNormalized: `${name}_${suffix.replaceAll("-", "").slice(0, 12)}`,
          passwordHash: "not-used",
        },
      }),
    ),
  );
  uploaderId = users[0]!.id;
  outsiderId = users[1]!.id;
});

after(async () => {
  await prisma.mediaProcessingJob.deleteMany({
    where: { mediaAttachment: { uploaderId: { in: [uploaderId, outsiderId] } } },
  });
  if (workspaceId) await prisma.workspace.delete({ where: { id: workspaceId } });
  await prisma.mediaUploadSession.deleteMany({
    where: { uploaderId: { in: [uploaderId, outsiderId] } },
  });
  await prisma.mediaAttachment.deleteMany({
    where: { uploaderId: { in: [uploaderId, outsiderId] } },
  });
  await prisma.mediaBlob.deleteMany({
    where: { createdByUserId: { in: [uploaderId, outsiderId] } },
  });
  await prisma.user.deleteMany({ where: { id: { in: [uploaderId, outsiderId] } } });
  await prisma.mediaQuotaUsage.deleteMany();
  await prisma.mediaStorageSettings.deleteMany();
  await prisma.$disconnect();
  await disconnectRedis();
  await rm(storageRoot, { recursive: true, force: true });
});

describe("resumable upload integration", () => {
  it("resumes, deduplicates chunk retries, finalizes once, and preserves access control", async () => {
    const png = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44,
      0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
    ]);
    const idempotencyKey = `upload-${randomUUID()}`;
    const session = await upload.createUploadSession(uploaderId, {
      filename: "pixel.png",
      mimeType: "image/png",
      sizeBytes: png.length,
      idempotencyKey,
      chunked: true,
      chunkSizeBytes: 8,
    });
    const repeated = await upload.createUploadSession(uploaderId, {
      filename: "pixel.png",
      mimeType: "image/png",
      sizeBytes: png.length,
      idempotencyKey,
      chunked: true,
      chunkSizeBytes: 8,
    });
    assert.equal(repeated.id, session.id);

    await upload.uploadChunk(uploaderId, session.id, 2, multipart(png.subarray(16, 24)));
    await upload.uploadChunk(uploaderId, session.id, 0, multipart(png.subarray(0, 8)));
    const retried = await upload.uploadChunk(
      uploaderId,
      session.id,
      0,
      multipart(png.subarray(0, 8)),
    );
    assert.deepEqual(retried.receivedChunkIndexes, [0, 2]);
    await assert.rejects(() =>
      upload.uploadChunk(uploaderId, session.id, 0, multipart(Buffer.alloc(8, 1))),
    );
    await upload.uploadChunk(uploaderId, session.id, 1, multipart(png.subarray(8, 16)));

    const completed = await upload.completeChunkedUpload(
      uploaderId,
      session.id,
      (await import("./blob.service.js")).sha256Hex(png),
    );
    assert.equal(completed.status, "ready");
    assert.ok(completed.attachment);
    const completedAgain = await upload.completeChunkedUpload(uploaderId, session.id);
    assert.equal(completedAgain.attachment?.id, completed.attachment?.id);

    const duplicateSession = await upload.createUploadSession(uploaderId, {
      filename: "pixel-copy.png",
      mimeType: "image/png",
      sizeBytes: png.length,
      idempotencyKey: `duplicate-${randomUUID()}`,
      chunked: false,
    });
    const duplicate = await upload.uploadSimpleFile(
      uploaderId,
      duplicateSession.id,
      multipart(png),
    );
    const [originalAttachment, duplicateAttachment] = await Promise.all([
      prisma.mediaAttachment.findUniqueOrThrow({ where: { id: completed.attachment!.id } }),
      prisma.mediaAttachment.findUniqueOrThrow({ where: { id: duplicate.attachment!.id } }),
    ]);
    assert.equal(
      originalAttachment.primaryBlobId === null
        ? null
        : (
            await prisma.mediaBlob.findUniqueOrThrow({
              where: { id: originalAttachment.primaryBlobId },
            })
          ).encryptionState,
      process.env.MEDIA_TEST_EXPECTED_ENCRYPTION_STATE ?? "external_unverified",
    );
    assert.equal(duplicateAttachment.primaryBlobId, originalAttachment.primaryBlobId);
    const { releaseBlob } = await import("./blob.service.js");
    await releaseBlob(duplicateAttachment.primaryBlobId);
    await prisma.mediaAttachment.delete({ where: { id: duplicateAttachment.id } });
    const sharedBlob = await prisma.mediaBlob.findUniqueOrThrow({
      where: { id: originalAttachment.primaryBlobId! },
    });
    assert.equal(sharedBlob.referenceCount, 1);
    assert.equal(sharedBlob.deletedAt, null);

    const stored = await prisma.mediaUploadSession.findUniqueOrThrow({
      where: { id: session.id },
      include: { chunks: true },
    });
    assert.equal(stored.reservedSizeBytes, 0n);
    assert.equal(stored.chunks.length, 0);
    await assert.rejects(() =>
      delivery.assertCanAccessAttachment(outsiderId, completed.attachment!.id),
    );
    const [{ buildApp }, { signAccessToken }] = await Promise.all([
      import("../../app.js"),
      import("../../lib/tokens.js"),
    ]);
    const previousInstallation = await prisma.installation.findUnique({
      where: { id: "default" },
      select: { state: true },
    });
    await prisma.installation.upsert({
      where: { id: "default" },
      create: { id: "default", state: "completed" },
      update: { state: "completed" },
    });
    const app = await buildApp();
    await app.ready();
    try {
      const outsiderResponse = await app.inject({
        method: "GET",
        url: `/api/media/attachments/${completed.attachment.id}/content`,
        headers: {
          authorization: `Bearer ${signAccessToken({
            sub: outsiderId,
            email: "outsider@test.orrbit.local",
          })}`,
        },
      });
      assert.equal(outsiderResponse.statusCode, 403);
      const ranged = await app.inject({
        method: "GET",
        url: `/api/media/attachments/${completed.attachment.id}/content`,
        headers: {
          authorization: `Bearer ${signAccessToken({
            sub: uploaderId,
            email: "uploader@test.orrbit.local",
          })}`,
          range: "bytes=-8",
        },
      });
      assert.equal(ranged.statusCode, 206);
      assert.equal(ranged.rawPayload.length, 8);
      assert.equal(ranged.headers["cache-control"], "private, no-store");
    } finally {
      await app.close();
      if (previousInstallation) {
        await prisma.installation.update({
          where: { id: "default" },
          data: { state: previousInstallation.state },
        });
      } else {
        await prisma.installation.delete({ where: { id: "default" } });
      }
    }

    const workspace = await prisma.workspace.create({
      data: {
        name: "Media access integration",
        slug: `media-access-${randomUUID()}`,
        ownerId: uploaderId,
        members: {
          create: [
            { userId: uploaderId, role: "owner" },
            { userId: outsiderId, role: "member" },
          ],
        },
      },
    });
    workspaceId = workspace.id;
    const channel = await prisma.channel.create({
      data: {
        workspaceId,
        name: "media",
        type: "public",
        createdById: uploaderId,
      },
    });
    const channelPng = Buffer.from(png);
    channelPng[channelPng.length - 1] = 2;
    const channelSession = await upload.createUploadSession(uploaderId, {
      channelId: channel.id,
      filename: "channel.png",
      mimeType: "image/png",
      sizeBytes: channelPng.length,
      idempotencyKey: `channel-${randomUUID()}`,
      chunked: false,
    });
    const channelCompleted = await upload.uploadSimpleFile(
      uploaderId,
      channelSession.id,
      multipart(channelPng),
    );
    assert.ok(channelCompleted.attachment);
    await delivery.assertCanAccessAttachment(outsiderId, channelCompleted.attachment.id);
    await prisma.workspaceMember.delete({
      where: { workspaceId_userId: { workspaceId, userId: outsiderId } },
    });
    await assert.rejects(() =>
      delivery.assertCanAccessAttachment(outsiderId, channelCompleted.attachment!.id),
    );

    const abandoned = await upload.createUploadSession(uploaderId, {
      filename: "abandoned.bin",
      mimeType: "application/octet-stream",
      sizeBytes: 8,
      idempotencyKey: `abandoned-${randomUUID()}`,
      chunked: true,
      chunkSizeBytes: 8,
    });
    await upload.uploadChunk(uploaderId, abandoned.id, 0, multipart(Buffer.alloc(8, 7)));
    await prisma.mediaUploadSession.update({
      where: { id: abandoned.id },
      data: { expiresAt: new Date(Date.now() - 1_000) },
    });
    const { runMediaCleanup } = await import("./cleanup.service.js");
    const preview = await runMediaCleanup({ dryRun: true, batchLimit: 100 });
    assert.ok(preview.expiredSessions >= 1);
    assert.equal(
      (await prisma.mediaUploadSession.findUniqueOrThrow({ where: { id: abandoned.id } }))
        .reservedSizeBytes,
      8n,
    );
    await runMediaCleanup({ dryRun: false, batchLimit: 100 });
    const cleaned = await prisma.mediaUploadSession.findUniqueOrThrow({
      where: { id: abandoned.id },
      include: { chunks: true },
    });
    assert.equal(cleaned.status, "expired");
    assert.equal(cleaned.reservedSizeBytes, 0n);
    assert.equal(cleaned.chunks.length, 0);
  });
});
