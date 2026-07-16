import { randomBytes } from "node:crypto";
import {
  DISCOVERY_LIMITS,
  REDIS_BULK_QUEUE_KEY,
  type BulkDownloadJobDTO,
  type CreateBulkDownloadInput,
} from "@orrbit/shared";
import { prisma } from "../../lib/prisma.js";
import { redis } from "../../lib/redis.js";
import { env, publicBaseUrl } from "../../config/env.js";
import { BadRequestError, ForbiddenError, NotFoundError } from "../../lib/errors.js";
import { assertCanAccessAttachment } from "./delivery.service.js";
import { getStorageAdapter } from "./storage/index.js";
import { buildStoreZip, sanitizeZipPath } from "./processors/zip-reader.js";
import { getIO, userRoom } from "../../websocket/emitter.js";
import { SOCKET_EVENTS } from "@orrbit/shared";

function toDto(job: {
  id: string;
  publicId: string;
  status: BulkDownloadJobDTO["status"];
  progress: number;
  itemCount: number;
  totalSourceBytes: bigint | number;
  archiveBytes: bigint | number | null;
  archiveFilename: string | null;
  error: string | null;
  createdAt: Date;
  readyAt: Date | null;
  expiresAt: Date | null;
  ownerId: string;
}): BulkDownloadJobDTO {
  return {
    id: job.id,
    publicId: job.publicId,
    status: job.status,
    progress: job.progress,
    itemCount: job.itemCount,
    totalSourceBytes: Number(job.totalSourceBytes),
    archiveBytes: job.archiveBytes != null ? Number(job.archiveBytes) : null,
    archiveFilename: job.archiveFilename,
    downloadUrl:
      job.status === "ready"
        ? `${publicBaseUrl}/api/media/bulk-downloads/${job.id}/archive`
        : null,
    error: job.error,
    createdAt: job.createdAt.toISOString(),
    readyAt: job.readyAt?.toISOString() ?? null,
    expiresAt: job.expiresAt?.toISOString() ?? null,
  };
}

function emitBulk(ownerId: string, job: BulkDownloadJobDTO): void {
  getIO()?.to(userRoom(ownerId)).emit(SOCKET_EVENTS.BULK_DOWNLOAD_UPDATED, { job });
}

export async function createBulkDownloadJob(
  userId: string,
  input: CreateBulkDownloadInput,
): Promise<BulkDownloadJobDTO> {
  if (!env.BULK_DOWNLOAD_ENABLED) {
    throw new BadRequestError("Bulk download is disabled");
  }

  const active = await prisma.bulkDownloadJob.count({
    where: {
      ownerId: userId,
      status: { in: ["pending", "preparing"] },
    },
  });
  if (active >= env.BULK_DOWNLOAD_MAX_JOBS_PER_USER) {
    throw new BadRequestError("Too many active bulk download jobs");
  }

  const uniqueIds = [...new Set(input.attachmentIds)].slice(0, env.BULK_DOWNLOAD_MAX_ITEMS);
  if (uniqueIds.length === 0) throw new BadRequestError("No attachments selected");

  const attachments = [];
  let totalBytes = 0;
  for (const id of uniqueIds) {
    const att = await assertCanAccessAttachment(userId, id);
    if (att.expiresAt && att.expiresAt.getTime() < Date.now()) {
      throw new ForbiddenError("Cannot include expired attachment");
    }
    // View-once / temporary: only allow if still active via message link.
    const link = await prisma.mediaMessageLink.findFirst({
      where: { mediaAttachmentId: id },
      include: { dmMessage: { select: { temporaryPolicy: true } } },
    });
    if (
      link?.dmMessage?.temporaryPolicy &&
      (link.dmMessage.temporaryPolicy.state === "expired" ||
        link.dmMessage.temporaryPolicy.state === "deleted" ||
        (link.dmMessage.temporaryPolicy.kind === "view_once" &&
          link.dmMessage.temporaryPolicy.state !== "active"))
    ) {
      throw new ForbiddenError("Cannot include temporary/view-once media");
    }
    const size = Number(att.optimizedSizeBytes ?? att.originalSizeBytes);
    totalBytes += size;
    attachments.push(att);
  }

  if (totalBytes > env.BULK_DOWNLOAD_MAX_TOTAL_BYTES) {
    throw new BadRequestError("Selected attachments exceed bulk size limit");
  }

  const usedNames = new Map<string, number>();
  const publicId = `bulk_${randomBytes(8).toString("hex")}`;
  const job = await prisma.bulkDownloadJob.create({
    data: {
      publicId,
      ownerId: userId,
      dmConversationId: input.dmConversationId ?? null,
      channelId: input.channelId ?? null,
      status: "pending",
      itemCount: attachments.length,
      totalSourceBytes: BigInt(totalBytes),
      expiresAt: new Date(Date.now() + env.BULK_DOWNLOAD_RETENTION_SECONDS * 1000),
      items: {
        create: attachments.map((att, index) => {
          const folder = folderForCategory(att.mediaCategory);
          const base = sanitizeZipPath(att.sanitizedFilename || att.originalFilename || "file");
          const count = usedNames.get(base) ?? 0;
          usedNames.set(base, count + 1);
          const name =
            count === 0
              ? base
              : base.replace(/(\.[^.]+)?$/, (ext) => ` (${count + 1})${ext ?? ""}`);
          return {
            mediaAttachmentId: att.id,
            archivePath: `${folder}/${name}`,
            sizeBytes: att.optimizedSizeBytes ?? att.originalSizeBytes,
            sortOrder: index,
          };
        }),
      },
    },
  });

  await redis.lpush(REDIS_BULK_QUEUE_KEY, job.id);
  const dto = toDto(job);
  emitBulk(userId, dto);
  return dto;
}

function folderForCategory(category: string): string {
  if (category === "image") return "Images";
  if (category === "video") return "Videos";
  if (category === "audio" || category === "voice") return "Audio";
  if (category === "document") return "Documents";
  return "Other";
}

export async function getBulkDownloadJob(
  userId: string,
  jobId: string,
): Promise<BulkDownloadJobDTO> {
  const job = await prisma.bulkDownloadJob.findFirst({ where: { id: jobId, ownerId: userId } });
  if (!job) throw new NotFoundError("Bulk download job not found");
  return toDto(job);
}

export async function cancelBulkDownloadJob(
  userId: string,
  jobId: string,
): Promise<BulkDownloadJobDTO> {
  const job = await prisma.bulkDownloadJob.findFirst({ where: { id: jobId, ownerId: userId } });
  if (!job) throw new NotFoundError("Bulk download job not found");
  if (job.status === "ready" || job.status === "expired" || job.status === "cancelled") {
    return toDto(job);
  }
  const updated = await prisma.bulkDownloadJob.update({
    where: { id: jobId },
    data: { status: "cancelled", cancelledAt: new Date(), progress: 100 },
  });
  const dto = toDto(updated);
  emitBulk(userId, dto);
  return dto;
}

export async function runBulkDownloadJob(jobId: string): Promise<void> {
  const job = await prisma.bulkDownloadJob.findUnique({
    where: { id: jobId },
    include: { items: { orderBy: { sortOrder: "asc" }, include: { mediaAttachment: true } } },
  });
  if (!job || job.status === "cancelled" || job.status === "expired") return;

  await prisma.bulkDownloadJob.update({
    where: { id: jobId },
    data: { status: "preparing", progress: 5 },
  });
  emitBulk(job.ownerId, toDto({ ...job, status: "preparing", progress: 5 }));

  try {
    const storage = getStorageAdapter();
    const files: Array<{ path: string; data: Buffer }> = [];
    let processed = 0;

    for (const item of job.items) {
      const fresh = await prisma.bulkDownloadJob.findUnique({
        where: { id: jobId },
        select: { status: true },
      });
      if (!fresh || fresh.status === "cancelled") return;

      const att = item.mediaAttachment;
      const blobId = att.primaryBlobId ?? att.originalBlobId;
      if (!blobId) continue;
      const blob = await prisma.mediaBlob.findFirst({ where: { id: blobId, deletedAt: null } });
      if (!blob) continue;
      const data = await storage.getObjectBuffer(blob.storageKey);
      files.push({ path: item.archivePath, data });
      processed += 1;
      const progress = Math.min(90, Math.round((processed / Math.max(1, job.items.length)) * 80) + 10);
      await prisma.bulkDownloadJob.update({
        where: { id: jobId },
        data: { progress },
      });
    }

    const zip = buildStoreZip(files);
    if (zip.length > env.BULK_DOWNLOAD_MAX_ARCHIVE_BYTES) {
      throw new Error("Generated archive exceeds size limit");
    }

    const key = `attachments/temp/bulk/${job.ownerId}/${job.publicId}.zip`;
    await storage.putObject({
      key,
      body: zip,
      contentType: "application/zip",
      contentLength: zip.length,
    });
    const expiresAt = new Date(Date.now() + env.BULK_DOWNLOAD_RETENTION_SECONDS * 1000);
    const updated = await prisma.bulkDownloadJob.update({
      where: { id: jobId },
      data: {
        status: "ready",
        progress: 100,
        archiveBytes: BigInt(zip.length),
        archiveStorageKey: key,
        archiveFilename: `orrbit-attachments-${job.publicId}.zip`,
        readyAt: new Date(),
        expiresAt,
        error: null,
      },
    });
    emitBulk(job.ownerId, toDto(updated));
  } catch (err) {
    const message = err instanceof Error ? err.message : "Bulk archive failed";
    const updated = await prisma.bulkDownloadJob.update({
      where: { id: jobId },
      data: { status: "failed", error: message.slice(0, 500), progress: 100 },
    });
    emitBulk(job.ownerId, toDto(updated));
  }
}

export async function streamBulkArchive(userId: string, jobId: string) {
  const job = await prisma.bulkDownloadJob.findFirst({ where: { id: jobId, ownerId: userId } });
  if (!job) throw new NotFoundError("Bulk download job not found");
  if (job.status === "expired" || (job.expiresAt && job.expiresAt.getTime() < Date.now())) {
    throw new ForbiddenError("Archive expired");
  }
  if (job.status !== "ready" || !job.archiveStorageKey) {
    throw new BadRequestError("Archive not ready");
  }
  await prisma.bulkDownloadJob.update({
    where: { id: jobId },
    data: { downloadedAt: new Date(), status: "downloaded" },
  });
  const storage = getStorageAdapter();
  const buffer = await storage.getObjectBuffer(job.archiveStorageKey);
  return {
    buffer,
    filename: job.archiveFilename ?? `${job.publicId}.zip`,
    mimeType: "application/zip",
  };
}

export async function claimNextBulkJob(): Promise<string | null> {
  const jobId = await redis.rpop(REDIS_BULK_QUEUE_KEY);
  if (jobId) return jobId;
  const pending = await prisma.bulkDownloadJob.findFirst({
    where: { status: "pending" },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });
  return pending?.id ?? null;
}

export async function cleanupBulkDownloads(): Promise<number> {
  const now = new Date();
  const expired = await prisma.bulkDownloadJob.findMany({
    where: {
      OR: [
        { expiresAt: { lt: now }, status: { in: ["ready", "downloaded", "pending", "preparing"] } },
        {
          status: "failed",
          updatedAt: { lt: new Date(now.getTime() - env.BULK_DOWNLOAD_RETENTION_SECONDS * 1000) },
        },
      ],
    },
    take: 50,
  });
  const storage = getStorageAdapter();
  for (const job of expired) {
    if (job.archiveStorageKey) {
      try {
        await storage.deleteObject(job.archiveStorageKey);
      } catch {
        /* ignore */
      }
    }
    await prisma.bulkDownloadJob.update({
      where: { id: job.id },
      data: {
        status: "expired",
        archiveStorageKey: null,
      },
    });
  }
  return expired.length;
}

void DISCOVERY_LIMITS;
