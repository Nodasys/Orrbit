import { prisma } from "../../lib/prisma.js";
import { env } from "../../config/env.js";
import { TooManyRequestsError } from "../../lib/errors.js";
import type { MediaQuotaDTO, MediaStorageMetricsDTO } from "@orrbit/shared";
import { MEDIA_CATEGORIES } from "@orrbit/shared";

export async function assertWithinUploadQuota(userId: string, additionalBytes: bigint): Promise<void> {
  const settings = await getMediaSettings();
  if (settings.maxUserStorageBytes) {
    const used = await userUsedBytes(userId);
    if (used + additionalBytes > settings.maxUserStorageBytes) {
      throw new TooManyRequestsError("User storage quota exceeded");
    }
  }
  if (settings.maxServerStorageBytes) {
    const used = await serverUsedBytes();
    if (used + additionalBytes > settings.maxServerStorageBytes) {
      throw new TooManyRequestsError("Server storage quota exceeded");
    }
  }
}

async function userUsedBytes(userId: string): Promise<bigint> {
  const rows = await prisma.mediaAttachment.aggregate({
    where: { uploaderId: userId, deletedAt: null },
    _sum: { optimizedSizeBytes: true, originalSizeBytes: true },
  });
  return rows._sum.optimizedSizeBytes ?? rows._sum.originalSizeBytes ?? 0n;
}

async function serverUsedBytes(): Promise<bigint> {
  const rows = await prisma.mediaBlob.aggregate({
    where: { deletedAt: null },
    _sum: { sizeBytes: true },
  });
  return rows._sum.sizeBytes ?? 0n;
}

export async function getMediaSettings() {
  const existing = await prisma.mediaStorageSettings.findFirst();
  if (existing) return existing;
  return prisma.mediaStorageSettings.create({ data: {} });
}

export async function getQuotaForUser(userId: string): Promise<MediaQuotaDTO> {
  const settings = await getMediaSettings();
  const used = Number(await userUsedBytes(userId));
  const serverUsed = Number(await serverUsedBytes());
  const byCategory = Object.fromEntries(MEDIA_CATEGORIES.map((c) => [c, 0])) as Record<
    (typeof MEDIA_CATEGORIES)[number],
    number
  >;
  const grouped = await prisma.mediaAttachment.groupBy({
    by: ["mediaCategory"],
    where: { uploaderId: userId, deletedAt: null },
    _sum: { optimizedSizeBytes: true },
  });
  for (const row of grouped) {
    byCategory[row.mediaCategory] = Number(row._sum.optimizedSizeBytes ?? 0);
  }

  const attachments = await prisma.mediaAttachment.findMany({
    where: { uploaderId: userId, deletedAt: null, optimizedSizeBytes: { not: null } },
    select: { originalSizeBytes: true, optimizedSizeBytes: true },
  });
  let savedByCompression = 0;
  for (const a of attachments) {
    if (a.optimizedSizeBytes != null && a.optimizedSizeBytes < a.originalSizeBytes) {
      savedByCompression += Number(a.originalSizeBytes - a.optimizedSizeBytes);
    }
  }

  const blobStats = await prisma.mediaBlob.aggregate({
    where: { deletedAt: null, referenceCount: { gt: 1 } },
    _sum: { sizeBytes: true },
    _count: true,
  });
  // Approximate dedup savings: each extra reference avoided rewriting the blob.
  const savedByDedup = Number(blobStats._sum.sizeBytes ?? 0);

  const queuedJobs = await prisma.mediaProcessingJob.count({
    where: { status: { in: ["queued", "processing"] } },
  });
  const failedJobs = await prisma.mediaProcessingJob.count({ where: { status: "failed" } });

  return {
    usedBytes: used,
    maxUserBytes: settings.maxUserStorageBytes != null ? Number(settings.maxUserStorageBytes) : null,
    maxServerBytes:
      settings.maxServerStorageBytes != null ? Number(settings.maxServerStorageBytes) : null,
    serverUsedBytes: serverUsed,
    byCategory,
    savedByCompressionBytes: savedByCompression,
    savedByDedupBytes: savedByDedup,
    queuedJobs,
    failedJobs,
  };
}

export async function getStorageMetrics(userId: string): Promise<MediaStorageMetricsDTO> {
  const quota = await getQuotaForUser(userId);
  const settings = await getMediaSettings();
  const orphaned = await prisma.mediaBlob.aggregate({
    where: { deletedAt: null, referenceCount: { lte: 0 } },
    _sum: { sizeBytes: true },
  });
  const warningPercent = settings.storageWarningPercent || env.STORAGE_QUOTA_WARNING_PERCENT;
  const nearFull =
    quota.maxServerBytes != null
      ? quota.serverUsedBytes / quota.maxServerBytes >= warningPercent / 100
      : false;

  return {
    ...quota,
    temporaryBytes: 0,
    orphanedBytes: Number(orphaned._sum.sizeBytes ?? 0),
    warningPercent,
    nearFull,
  };
}
