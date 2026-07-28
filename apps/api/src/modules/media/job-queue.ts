import { randomBytes } from "node:crypto";
import type { MediaJobType, MediaProcessingStatus, Prisma } from "@prisma/client";
import { REDIS_MEDIA_QUEUE_KEY } from "@orrbit/shared";
import { prisma } from "../../lib/prisma.js";
import { redis } from "../../lib/redis.js";
import { env } from "../../config/env.js";
import { increment } from "../../lib/metrics.js";

export async function enqueueMediaJob(params: {
  mediaAttachmentId: string;
  jobType: MediaJobType;
  payload?: Prisma.InputJsonValue;
  runAfter?: Date;
}): Promise<string> {
  const job = await prisma.mediaProcessingJob.create({
    data: {
      mediaAttachmentId: params.mediaAttachmentId,
      jobType: params.jobType,
      status: "queued",
      payload: params.payload ?? {},
      runAfter: params.runAfter ?? new Date(),
    },
  });
  // PostgreSQL is authoritative; Redis only lowers queue latency.
  await redis.lpush(REDIS_MEDIA_QUEUE_KEY, job.id).catch(() => undefined);
  return job.id;
}

export async function claimNextJob(workerId: string): Promise<string | null> {
  const jobId = await redis.rpop(REDIS_MEDIA_QUEUE_KEY).catch(() => null);
  if (!jobId) {
    // Recover stuck queued jobs after restart (DB is source of truth).
    const pending = await prisma.mediaProcessingJob.findFirst({
      where: {
        status: "queued",
        runAfter: { lte: new Date() },
      },
      orderBy: { createdAt: "asc" },
      select: { id: true },
    });
    if (!pending) return null;
    return claimJobById(pending.id, workerId);
  }
  return claimJobById(jobId, workerId);
}

async function claimJobById(jobId: string, workerId: string): Promise<string | null> {
  const updated = await prisma.mediaProcessingJob.updateMany({
    where: {
      id: jobId,
      status: { in: ["queued", "failed"] },
      attempts: { lt: 10 },
    },
    data: {
      status: "processing",
      lockedAt: new Date(),
      lockedBy: workerId,
      attempts: { increment: 1 },
    },
  });
  if (updated.count === 0) return null;
  return jobId;
}

export async function updateJobProgress(jobId: string, progress: number): Promise<void> {
  await prisma.mediaProcessingJob.update({
    where: { id: jobId },
    data: { progress: Math.max(0, Math.min(100, Math.round(progress))) },
  });
  const job = await prisma.mediaProcessingJob.findUnique({
    where: { id: jobId },
    select: { mediaAttachmentId: true, mediaAttachment: { select: { status: true } } },
  });
  if (!job) return;
  const clamped = Math.max(0, Math.min(100, Math.round(progress)));
  // Don't flip already-displayable attachments back to "processing" (instant-upload UX).
  const keepReady = job.mediaAttachment.status === "ready";
  await prisma.mediaAttachment.update({
    where: { id: job.mediaAttachmentId },
    data: keepReady
      ? { progress: clamped }
      : { progress: clamped, status: "processing" },
  });
}

export async function completeJob(jobId: string): Promise<void> {
  await prisma.mediaProcessingJob.update({
    where: { id: jobId },
    data: {
      status: "ready",
      progress: 100,
      completedAt: new Date(),
      lockedAt: null,
      lockedBy: null,
    },
  });
  increment("orrbit_media_jobs_completed_total");
}

export async function deferJob(
  jobId: string,
  reason: string,
  delayMs = 60_000,
): Promise<void> {
  await prisma.mediaProcessingJob.update({
    where: { id: jobId },
    data: {
      status: "queued",
      attempts: { decrement: 1 },
      lastError: reason.slice(0, 1_000),
      lockedAt: null,
      lockedBy: null,
      runAfter: new Date(Date.now() + delayMs),
    },
  });
}

export async function failJob(
  jobId: string,
  error: string,
  options: { retryable?: boolean } = {},
): Promise<void> {
  const job = await prisma.mediaProcessingJob.findUnique({ where: { id: jobId } });
  if (!job) return;
  const retry = (options.retryable ?? true) && job.attempts < job.maxAttempts;
  const status: MediaProcessingStatus = retry ? "queued" : "failed";
  const backoffMs = Math.min(60_000, 2 ** job.attempts * 1000);
  await prisma.mediaProcessingJob.update({
    where: { id: jobId },
    data: {
      status,
      lastError: error.slice(0, 1000),
      lockedAt: null,
      lockedBy: null,
      runAfter: retry ? new Date(Date.now() + backoffMs) : new Date(),
    },
  });
  if (retry) {
    increment("orrbit_media_job_retries_total");
    setTimeout(() => {
      void redis.lpush(REDIS_MEDIA_QUEUE_KEY, jobId).catch(() => undefined);
    }, backoffMs);
  } else {
    increment("orrbit_media_jobs_failed_total");
    await prisma.mediaAttachment.update({
      where: { id: job.mediaAttachmentId },
      data: { status: "failed", processingError: error.slice(0, 1000), progress: 0 },
    });
  }
}

export function createWorkerId(): string {
  return `${env.MEDIA_WORKER_ID}-${randomBytes(4).toString("hex")}`;
}
