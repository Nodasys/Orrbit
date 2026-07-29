import { createHash, randomBytes } from "node:crypto";
import { prisma } from "../../lib/prisma.js";
import { getStorageAdapter, mediaCategoryPrefix } from "./storage/index.js";
import { Prisma, type MediaBlob } from "@prisma/client";
import { recordPhysicalBytesInTransaction } from "./quota.service.js";

export function sha256Hex(buffer: Buffer): string {
  return createHash("sha256").update(buffer).digest("hex");
}

export function newPublicId(): string {
  return randomBytes(18).toString("base64url");
}

export function buildStorageKey(
  category:
    | "images"
    | "videos"
    | "audio"
    | "documents"
    | "thumbnails"
    | "previews"
    | "temp"
    | "originals"
    | "quarantine",
  id: string,
  ext: string,
): string {
  const safeExt = (ext || "bin").replace(/[^a-z0-9]/gi, "").slice(0, 12) || "bin";
  return `${mediaCategoryPrefix(category)}/${id}.${safeExt}`;
}

export async function storeBlob(params: {
  buffer: Buffer;
  mimeType: string;
  category:
    | "images"
    | "videos"
    | "audio"
    | "documents"
    | "thumbnails"
    | "previews"
    | "originals"
    | "quarantine";
  ext: string;
  userId?: string;
}): Promise<{
  id: string;
  checksumSha256: string;
  sizeBytes: bigint;
  storageKey: string;
  reused: boolean;
}> {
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

  if (existing?.deletedAt) {
    const resurrected = await prisma.$transaction(async (tx) => {
      const claimed = await tx.mediaBlob.updateMany({
        where: { id: existing.id, deletedAt: { not: null } },
        data: {
          sizeBytes: BigInt(params.buffer.length),
          mimeType: params.mimeType,
          storageKey,
          storageDriver: storage.driver,
          encryptionState: storage.encryptionState,
          referenceCount: 1,
          createdByUserId: params.userId ?? null,
          deletedAt: null,
          eligibleForDeletionAt: null,
        },
      });
      if (claimed.count === 0) return null;
      await recordPhysicalBytesInTransaction(tx, BigInt(params.buffer.length));
      return tx.mediaBlob.findUniqueOrThrow({ where: { id: existing.id } });
    });
    if (resurrected) {
      return {
        id: resurrected.id,
        checksumSha256,
        sizeBytes: resurrected.sizeBytes,
        storageKey: resurrected.storageKey,
        reused: false,
      };
    }
    await storage.deleteObject(storageKey).catch(() => undefined);
    return storeBlob(params);
  }

  let created: MediaBlob;
  try {
    created = await prisma.$transaction(async (tx) => {
      await recordPhysicalBytesInTransaction(tx, BigInt(params.buffer.length));
      return tx.mediaBlob.create({
        data: {
          checksumSha256,
          sizeBytes: BigInt(params.buffer.length),
          mimeType: params.mimeType,
          storageKey,
          storageDriver: storage.driver,
          encryptionState: storage.encryptionState,
          referenceCount: 1,
          createdByUserId: params.userId ?? null,
        },
      });
    });
  } catch (error) {
    await storage.deleteObject(storageKey).catch(() => undefined);
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const raced = await prisma.mediaBlob.findUnique({ where: { checksumSha256 } });
      if (raced && !raced.deletedAt) {
        const reused = await prisma.mediaBlob.update({
          where: { id: raced.id },
          data: { referenceCount: { increment: 1 }, eligibleForDeletionAt: null },
        });
        return {
          id: reused.id,
          checksumSha256,
          sizeBytes: reused.sizeBytes,
          storageKey: reused.storageKey,
          reused: true,
        };
      }
    }
    throw error;
  }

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
  await prisma.mediaBlob.updateMany({
    where: { id: blobId, referenceCount: { gt: 0 } },
    data: { referenceCount: { decrement: 1 } },
  });
  const blob = await prisma.mediaBlob.findUnique({ where: { id: blobId } });
  if (!blob) return;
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
  await storage.deleteObject(blob.storageKey);
  await prisma.$transaction(async (tx) => {
    await tx.mediaBlob.update({
      where: { id: blobId },
      data: { deletedAt: new Date(), storageKey: `${blob.storageKey}.deleted` },
    });
    await recordPhysicalBytesInTransaction(tx, -blob.sizeBytes);
  });
}
