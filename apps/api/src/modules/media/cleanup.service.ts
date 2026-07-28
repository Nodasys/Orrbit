import { env } from "../../config/env.js";
import { prisma } from "../../lib/prisma.js";
import { hardDeleteBlob, releaseBlob } from "./blob.service.js";
import { cleanupBulkDownloads } from "./bulk-download.service.js";
import { reconcileMediaQuotaUsage, releaseUploadReservation } from "./quota.service.js";
import { getStorageAdapter } from "./storage/index.js";
import { increment } from "../../lib/metrics.js";

export interface MediaCleanupReport {
  dryRun: boolean;
  batchLimit: number;
  expiredSessions: number;
  expiredAttachments: number;
  deletedAttachments: number;
  orphanBlobs: number;
  orphanedBlobRecords: number;
  expiredBulkJobs: number;
  orphanExtracts: number;
  resetStuckJobs: number;
  candidateBytes: number;
}

export async function runMediaCleanup(options: {
  dryRun?: boolean;
  batchLimit?: number;
} = {}): Promise<MediaCleanupReport> {
  const dryRun = options.dryRun ?? true;
  const batchLimit = Math.max(1, Math.min(options.batchLimit ?? 100, 500));
  const now = new Date();
  const staleCutoff = new Date(now.getTime() - 60 * 60_000);
  const graceCutoff = new Date(
    now.getTime() - env.ATTACHMENTS_DELETED_GRACE_DAYS * 86_400_000,
  );

  const [expiredSessions, expiredAttachments, pendingDelete, orphanBlobs, unreferencedBlobs, staleExtracts, stuckJobs] =
    await Promise.all([
      prisma.mediaUploadSession.findMany({
        where: {
          OR: [
            { expiresAt: { lt: now }, status: { in: ["uploading", "expired", "cancelled"] } },
            { status: "processing", updatedAt: { lt: staleCutoff }, expiresAt: { lt: now } },
          ],
        },
        include: { chunks: true },
        take: batchLimit,
        orderBy: { expiresAt: "asc" },
      }),
      prisma.mediaAttachment.findMany({
        where: {
          expiresAt: { lt: now },
          deletedAt: null,
          retentionState: { in: ["temporary", "active"] },
        },
        select: { id: true },
        take: batchLimit,
      }),
      prisma.mediaAttachment.findMany({
        where: {
          deletedAt: { not: null },
          updatedAt: { lt: graceCutoff },
          retentionState: { in: ["pending_deletion", "temporary", "active"] },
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
        take: batchLimit,
      }),
      prisma.mediaBlob.findMany({
        where: {
          deletedAt: null,
          referenceCount: { lte: 0 },
          eligibleForDeletionAt: { lte: now },
        },
        select: { id: true, sizeBytes: true },
        take: batchLimit,
      }),
      prisma.mediaBlob.findMany({
        where: {
          deletedAt: null,
          referenceCount: { gt: 0 },
          createdAt: { lt: staleCutoff },
          primaryFor: { none: {} },
          thumbnailFor: { none: {} },
          previewFor: { none: {} },
          fullscreenFor: { none: {} },
          posterFor: { none: {} },
          originalFor: { none: {} },
          compatibilityFor: { none: {} },
        },
        select: { id: true, sizeBytes: true },
        take: batchLimit,
      }),
      prisma.documentExtract.findMany({
        where: {
          OR: [
            { mediaAttachment: { deletedAt: { not: null } } },
            { mediaAttachment: { expiresAt: { lt: now } } },
          ],
        },
        select: { id: true },
        take: batchLimit,
      }),
      prisma.mediaProcessingJob.findMany({
        where: { status: "processing", lockedAt: { lt: staleCutoff } },
        select: { id: true },
        take: batchLimit,
      }),
    ]);

  const bulkCandidates = await prisma.bulkDownloadJob.findMany({
    where: {
      expiresAt: { lt: now },
      status: { in: ["ready", "failed", "cancelled"] },
    },
    select: { archiveBytes: true },
    take: batchLimit,
  });
  const candidateBytes =
    expiredSessions.reduce(
      (total, session) =>
        total + session.chunks.reduce((chunkTotal, chunk) => chunkTotal + chunk.sizeBytes, 0),
      0,
    ) +
    orphanBlobs.reduce((total, blob) => total + Number(blob.sizeBytes), 0) +
    unreferencedBlobs.reduce((total, blob) => total + Number(blob.sizeBytes), 0) +
    bulkCandidates.reduce((total, job) => total + Number(job.archiveBytes ?? 0n), 0);

  if (!dryRun) {
    const storage = getStorageAdapter();
    for (const session of expiredSessions) {
      const claimed = await prisma.mediaUploadSession.updateMany({
        where: {
          id: session.id,
          reservedSizeBytes: { gt: 0n },
          status: { in: ["uploading", "processing", "expired", "cancelled"] },
        },
        data: { status: "expired", reservedSizeBytes: 0n },
      });
      if (claimed.count > 0) await releaseUploadReservation(session);
      for (const chunk of session.chunks) {
        try {
          await storage.deleteObject(chunk.storageKey);
          await prisma.mediaUploadChunk.delete({ where: { id: chunk.id } });
        } catch {
          // Keep the row so the next bounded cleanup can retry the physical delete.
        }
      }
    }

    if (expiredAttachments.length > 0) {
      await prisma.mediaAttachment.updateMany({
        where: { id: { in: expiredAttachments.map((attachment) => attachment.id) } },
        data: {
          deletedAt: now,
          retentionState: "pending_deletion",
          status: "expired",
        },
      });
    }

    for (const attachment of pendingDelete) {
      const blobIds = new Set(
        [
          attachment.primaryBlobId,
          attachment.thumbnailBlobId,
          attachment.previewBlobId,
          attachment.fullscreenBlobId,
          attachment.posterBlobId,
          attachment.originalBlobId,
          attachment.compatibilityBlobId,
        ].filter((id): id is string => Boolean(id)),
      );
      for (const blobId of blobIds) await releaseBlob(blobId);
      await prisma.mediaAttachment.delete({ where: { id: attachment.id } });
    }
    for (const blob of orphanBlobs) await hardDeleteBlob(blob.id);
    if (unreferencedBlobs.length > 0) {
      await prisma.mediaBlob.updateMany({
        where: { id: { in: unreferencedBlobs.map((blob) => blob.id) } },
        data: { referenceCount: 0, eligibleForDeletionAt: now },
      });
    }
    if (staleExtracts.length > 0) {
      await prisma.documentExtract.deleteMany({
        where: { id: { in: staleExtracts.map((extract) => extract.id) } },
      });
    }
    if (stuckJobs.length > 0) {
      await prisma.mediaProcessingJob.updateMany({
        where: { id: { in: stuckJobs.map((job) => job.id) } },
        data: {
          status: "queued",
          lockedAt: null,
          lockedBy: null,
          runAfter: now,
          lastError: "Recovered stale worker lock",
        },
      });
    }
    await cleanupBulkDownloads();
    await reconcileMediaQuotaUsage();
    increment("orrbit_media_cleanup_runs_total");
    increment("orrbit_media_cleanup_candidate_bytes_total", undefined, candidateBytes);
  }

  return {
    dryRun,
    batchLimit,
    expiredSessions: expiredSessions.length,
    expiredAttachments: expiredAttachments.length,
    deletedAttachments: pendingDelete.length,
    orphanBlobs: orphanBlobs.length,
    orphanedBlobRecords: unreferencedBlobs.length,
    expiredBulkJobs: bulkCandidates.length,
    orphanExtracts: staleExtracts.length,
    resetStuckJobs: stuckJobs.length,
    candidateBytes,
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
        retentionState: nextCount === 0 ? "pending_deletion" : link.mediaAttachment.retentionState,
        status: nextCount === 0 ? "pending_deletion" : link.mediaAttachment.status,
      },
    });
  }
}
