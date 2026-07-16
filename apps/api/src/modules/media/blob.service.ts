import { createHash, randomBytes } from "node:crypto";
import { prisma } from "../../lib/prisma.js";
import { getStorageAdapter, mediaCategoryPrefix } from "./storage/index.js";

export function sha256Hex(buffer: Buffer): string {
  return createHash("sha256").update(buffer).digest("hex");
}

export function newPublicId(): string {
  return randomBytes(18).toString("base64url");
}

export function buildStorageKey(
  category: "images" | "videos" | "audio" | "documents" | "thumbnails" | "previews" | "temp" | "originals",
  id: string,
  ext: string,
): string {
  const safeExt = (ext || "bin").replace(/[^a-z0-9]/gi, "").slice(0, 12) || "bin";
  return `${mediaCategoryPrefix(category)}/${id}.${safeExt}`;
}

export async function storeBlob(params: {
  buffer: Buffer;
  mimeType: string;
  category: "images" | "videos" | "audio" | "documents" | "thumbnails" | "previews" | "originals";
  ext: string;
  userId?: string;
}): Promise<{ id: string; checksumSha256: string; sizeBytes: bigint; storageKey: string; reused: boolean }> {
  const checksumSha256 = sha256Hex(params.buffer);
  const existing = await prisma.mediaBlob.findUnique({
    where: { checksumSha256 },
  });
  if (existing && !existing.deletedAt) {
    await prisma.mediaBlob.update({
      where: { id: existing.id },
      data: {
        referenceCount: { increment: 1 },
        eligibleForDeletionAt: null,
      },
    });
    return {
      id: existing.id,
      checksumSha256,
      sizeBytes: existing.sizeBytes,
      storageKey: existing.storageKey,
      reused: true,
    };
  }

  const storage = getStorageAdapter();
  const objectId = randomBytes(16).toString("hex");
  const storageKey = buildStorageKey(params.category, objectId, params.ext);
  await storage.putObject({
    key: storageKey,
    body: params.buffer,
    contentType: params.mimeType,
    contentLength: params.buffer.length,
  });

  const created = await prisma.mediaBlob.create({
    data: {
      checksumSha256,
      sizeBytes: BigInt(params.buffer.length),
      mimeType: params.mimeType,
      storageKey,
      storageDriver: storage.driver,
      referenceCount: 1,
      createdByUserId: params.userId ?? null,
    },
  });

  return {
    id: created.id,
    checksumSha256,
    sizeBytes: created.sizeBytes,
    storageKey,
    reused: false,
  };
}

export async function releaseBlob(blobId: string | null | undefined): Promise<void> {
  if (!blobId) return;
  const blob = await prisma.mediaBlob.update({
    where: { id: blobId },
    data: { referenceCount: { decrement: 1 } },
  });
  if (blob.referenceCount <= 0) {
    const graceDays = 7;
    await prisma.mediaBlob.update({
      where: { id: blobId },
      data: {
        referenceCount: 0,
        eligibleForDeletionAt: new Date(Date.now() + graceDays * 86_400_000),
      },
    });
  }
}

export async function hardDeleteBlob(blobId: string): Promise<void> {
  const blob = await prisma.mediaBlob.findUnique({ where: { id: blobId } });
  if (!blob) return;
  if (blob.referenceCount > 0) return;
  const storage = getStorageAdapter();
  await storage.deleteObject(blob.storageKey).catch(() => undefined);
  await prisma.mediaBlob.update({
    where: { id: blobId },
    data: { deletedAt: new Date(), storageKey: `${blob.storageKey}.deleted` },
  });
}
