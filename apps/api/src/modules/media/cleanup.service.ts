import { prisma } from "../../lib/prisma.js";
import { env } from "../../config/env.js";
import { hardDeleteBlob, releaseBlob } from "./blob.service.js";
import { getMediaTempRoot } from "./storage/index.js";
import { rm } from "node:fs/promises";
import { join } from "node:path";

export async function runMediaCleanup(): Promise<{
  expiredSessions: number;
  orphanBlobs: number;
  deletedAttachments: number;
  expiredBulkJobs: number;
  orphanExtracts: number;
}> {
  const now = new Date();

  const expiredSessions = await prisma.mediaUploadSession.findMany({
    where: {
      OR: [
        { expiresAt: { lt: now }, status: { in: ["uploading", "pending", "expired"] } },
        { status: "cancelled", updatedAt: { lt: new Date(now.getTime() - 3_600_000) } },
      ],
    },
    select: { id: true, publicId: true },
  });
  for (const session of expiredSessions) {
    await rm(join(getMediaTempRoot(), session.publicId), { recursive: true, force: true }).catch(
      () => undefined,
    );
    await prisma.mediaUploadSession.update({
      where: { id: session.id },
      data: { status: "expired" },
    });
  }

  const graceMs = env.ATTACHMENTS_DELETED_GRACE_DAYS * 86_400_000;
  const pendingDelete = await prisma.mediaAttachment.findMany({
    where: {
      deletedAt: { not: null },
      updatedAt: { lt: new Date(now.getTime() - graceMs) },
    },
    select: {
      id: true,
      primaryBlobId: true,
      thumbnailBlobId: true,
      previewBlobId: true,
      fullscreenBlobId: true,
      posterBlobId: true,
      originalBlobId: true,
      compatibilityBlobId: true,
    },
  });

  for (const row of pendingDelete) {
    for (const blobId of [
      row.primaryBlobId,
      row.thumbnailBlobId,
      row.previewBlobId,
      row.fullscreenBlobId,
      row.posterBlobId,
      row.originalBlobId,
      row.compatibilityBlobId,
    ]) {
      await releaseBlob(blobId);
    }
    await prisma.mediaAttachment.delete({ where: { id: row.id } });
  }

  const orphanBlobs = await prisma.mediaBlob.findMany({
    where: {
      deletedAt: null,
      referenceCount: { lte: 0 },
      eligibleForDeletionAt: { lte: now },
    },
    select: { id: true },
    take: 100,
  });
  for (const blob of orphanBlobs) {
    await hardDeleteBlob(blob.id);
  }

  const { cleanupBulkDownloads } = await import("./bulk-download.service.js");
  const expiredBulkJobs = await cleanupBulkDownloads();

  // Remove extract rows for expired/deleted attachments (cascade covers hard deletes).
  const staleExtracts = await prisma.documentExtract.findMany({
    where: {
      OR: [
        { mediaAttachment: { deletedAt: { not: null } } },
        { mediaAttachment: { expiresAt: { lt: now } } },
      ],
    },
    select: { id: true },
    take: 100,
  });
  if (staleExtracts.length) {
    await prisma.documentExtract.deleteMany({
      where: { id: { in: staleExtracts.map((r) => r.id) } },
    });
  }

  return {
    expiredSessions: expiredSessions.length,
    orphanBlobs: orphanBlobs.length,
    deletedAttachments: pendingDelete.length,
    expiredBulkJobs,
    orphanExtracts: staleExtracts.length,
  };
}

export async function detachMediaFromDmMessage(messageId: string): Promise<void> {
  const links = await prisma.mediaMessageLink.findMany({
    where: { dmMessageId: messageId },
    include: { mediaAttachment: true },
  });
  for (const link of links) {
    await prisma.mediaMessageLink.delete({ where: { id: link.id } });
    const nextCount = Math.max(0, link.mediaAttachment.referenceCount - 1);
    await prisma.mediaAttachment.update({
      where: { id: link.mediaAttachmentId },
      data: {
        referenceCount: nextCount,
        deletedAt: nextCount === 0 ? new Date() : link.mediaAttachment.deletedAt,
        status: nextCount === 0 ? "pending_deletion" : link.mediaAttachment.status,
      },
    });
  }
}
