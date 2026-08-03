import { hostname } from "node:os";
import type { LifecycleJobDTO } from "@orrbit/shared";
import type { LifecycleJob, LifecycleJobType, Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";

export const LIFECYCLE_HANDLER_VERSION = 1;
const workerId = `${hostname()}-${process.pid}`;
const staleLockCutoff = () => new Date(Date.now() - 15 * 60_000);

type Db = Prisma.TransactionClient | typeof prisma;

export function toLifecycleJobDTO(job: LifecycleJob): LifecycleJobDTO {
  return {
    id: job.id,
    type: job.type,
    status: job.status,
    targetType: job.targetType,
    targetId: job.targetId,
    phase: job.phase,
    processedItems: job.processedItems,
    totalItems: job.totalItems,
    runAfter: job.runAfter.toISOString(),
    attempts: job.attempts,
    lastError: job.lastError,
    report:
      job.report && typeof job.report === "object" && !Array.isArray(job.report)
        ? (job.report as Record<string, unknown>)
        : null,
    createdAt: job.createdAt.toISOString(),
    updatedAt: job.updatedAt.toISOString(),
    completedAt: job.completedAt?.toISOString() ?? null,
  };
}

export async function enqueueLifecycleJob(
  input: {
    type: LifecycleJobType;
    targetType: string;
    targetId: string;
    requestedById?: string | null;
    idempotencyKey: string;
    phase?: string;
    runAfter?: Date;
    totalItems?: number | null;
    publicTokenHash?: string | null;
    publicTokenExpiresAt?: Date | null;
  },
  db: Db = prisma,
): Promise<LifecycleJob> {
  return db.lifecycleJob.upsert({
    where: { idempotencyKey: input.idempotencyKey },
    create: {
      ...input,
      handlerVersion: LIFECYCLE_HANDLER_VERSION,
      phase: input.phase ?? "pending",
      runAfter: input.runAfter ?? new Date(),
    },
    update: {},
  });
}

export async function cancelLifecycleJobs(
  targetType: string,
  targetId: string,
  type: LifecycleJobType,
  db: Db = prisma,
): Promise<number> {
  const result = await db.lifecycleJob.updateMany({
    where: {
      targetType,
      targetId,
      type,
      status: { in: ["queued", "processing", "failed"] },
    },
    data: {
      status: "cancelled",
      lockedAt: null,
      lockedBy: null,
      completedAt: new Date(),
    },
  });
  return result.count;
}

export async function updateLifecycleProgress(
  jobId: string,
  input: {
    phase?: string;
    cursor?: string | null;
    processedItems?: number;
    incrementProcessedItems?: number;
    totalItems?: number | null;
    report?: Prisma.InputJsonValue;
  },
): Promise<void> {
  await prisma.lifecycleJob.update({
    where: { id: jobId },
    data: {
      phase: input.phase,
      cursor: input.cursor,
      processedItems:
        input.processedItems !== undefined
          ? input.processedItems
          : input.incrementProcessedItems !== undefined
            ? { increment: input.incrementProcessedItems }
            : undefined,
      totalItems: input.totalItems,
      report: input.report,
    },
  });
}

export async function completeLifecycleJob(
  jobId: string,
  report: Prisma.InputJsonValue,
): Promise<void> {
  await prisma.lifecycleJob.update({
    where: { id: jobId },
    data: {
      status: "completed",
      phase: "completed",
      report,
      completedAt: new Date(),
      lockedAt: null,
      lockedBy: null,
      lastError: null,
    },
  });
}

async function claimNextLifecycleJob(): Promise<LifecycleJob | null> {
  await prisma.lifecycleJob.updateMany({
    where: {
      status: "processing",
      lockedAt: { lt: staleLockCutoff() },
    },
    data: {
      status: "queued",
      lockedAt: null,
      lockedBy: null,
      runAfter: new Date(),
      lastError: "Recovered stale lifecycle worker lock",
    },
  });

  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id"
      FROM "LifecycleJob"
      WHERE "status" IN ('queued', 'failed')
        AND "runAfter" <= NOW()
        AND "handlerVersion" = ${LIFECYCLE_HANDLER_VERSION}
        AND "attempts" < "maxAttempts"
      ORDER BY "runAfter" ASC, "createdAt" ASC
      FOR UPDATE SKIP LOCKED
      LIMIT 1
    `;
    const id = rows[0]?.id;
    if (!id) return null;
    return tx.lifecycleJob.update({
      where: { id },
      data: {
        status: "processing",
        lockedAt: new Date(),
        lockedBy: workerId,
      },
    });
  });
}

async function releaseForNextPhase(jobId: string): Promise<void> {
  await prisma.lifecycleJob.updateMany({
    where: { id: jobId, status: "processing" },
    data: {
      status: "queued",
      runAfter: new Date(),
      lockedAt: null,
      lockedBy: null,
      lastError: null,
    },
  });
}

async function failLifecycleJob(job: LifecycleJob, error: unknown): Promise<void> {
  const attempts = job.attempts + 1;
  const permanent = attempts >= job.maxAttempts;
  const message = error instanceof Error ? error.message : "Lifecycle job failed";
  await prisma.lifecycleJob.update({
    where: { id: job.id },
    data: {
      status: permanent ? "failed" : "queued",
      attempts,
      runAfter: permanent
        ? new Date()
        : new Date(Date.now() + Math.min(15 * 60_000, 2 ** attempts * 1_000)),
      lockedAt: null,
      lockedBy: null,
      lastError: message.slice(0, 1_000),
      report: permanent
        ? {
            result: "failed",
            phase: job.phase,
            reason: message.slice(0, 500),
          }
        : undefined,
    },
  });
}

export async function processNextLifecycleJob(): Promise<boolean> {
  const job = await claimNextLifecycleJob();
  if (!job) return false;
  try {
    if (job.type === "account_deletion") {
      const { processAccountDeletionPhase } = await import("./account-lifecycle.service.js");
      await processAccountDeletionPhase(job);
    } else if (job.type === "workspace_deletion") {
      const { processWorkspaceDeletionPhase } = await import("./workspace-lifecycle.service.js");
      await processWorkspaceDeletionPhase(job);
    } else if (job.type === "data_export") {
      const { processDataExportJob } = await import("../settings/export.service.js");
      await processDataExportJob(job);
    } else if (job.type === "retention") {
      const { processRetentionPhase } = await import("./retention.service.js");
      await processRetentionPhase(job);
    }
    await releaseForNextPhase(job.id);
  } catch (error) {
    await failLifecycleJob(job, error);
  }
  return true;
}

export async function processLifecycleBatch(limit = 10): Promise<number> {
  let processed = 0;
  while (processed < Math.max(1, Math.min(limit, 100))) {
    if (!(await processNextLifecycleJob())) break;
    processed += 1;
  }
  return processed;
}
