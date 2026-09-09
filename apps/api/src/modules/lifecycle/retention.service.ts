import type { LifecycleJob } from "@prisma/client";
import { Prisma } from "@prisma/client";
import { toEncryptedMessageFields } from "../../lib/message-crypto.js";
import { prisma } from "../../lib/prisma.js";
import { runMediaCleanup } from "../media/cleanup.service.js";
import { cleanupExpiredNotifications } from "../notifications/notification-retention.js";
import { getStorageAdapter } from "../media/storage/index.js";
import { applyRetention } from "../operations/backup.service.js";
import {
  completeLifecycleJob,
  enqueueLifecycleJob,
  updateLifecycleProgress,
} from "./job.service.js";

const BATCH = 200;
const phases = [
  "exports",
  "invitations",
  "sessions",
  "reports",
  "audit_logs",
  "notifications",
  "message_tombstones",
  "media",
  "backups",
] as const;

function cutoff(days: number): Date {
  return new Date(Date.now() - days * 86_400_000);
}

async function policy(id: string) {
  return prisma.retentionPolicy.findUnique({ where: { id } });
}

async function advance(jobId: string, phase: string, report?: Prisma.InputJsonValue) {
  await updateLifecycleProgress(jobId, { phase, cursor: null, report });
}

export async function enqueueDailyRetention(now = new Date(), keySuffix = "") {
  return enqueueLifecycleJob({
    type: "retention",
    targetType: "instance",
    targetId: "global",
    idempotencyKey: `retention:${now.toISOString().slice(0, 10)}${keySuffix}`,
    phase: phases[0],
  });
}

export async function processRetentionPhase(job: LifecycleJob): Promise<void> {
  if (job.phase === "exports") {
    const current = await policy("account_exports");
    if (current?.enabled) {
      const rows = await prisma.dataExportJob.findMany({
        where: { expiresAt: { lt: new Date() }, status: { not: "expired" } },
        take: BATCH,
      });
      for (const row of rows) {
        if (row.storageKey) {
          await getStorageAdapter()
            .deleteObject(row.storageKey)
            .catch(() => undefined);
        }
      }
      if (rows.length) {
        await prisma.dataExportJob.updateMany({
          where: { id: { in: rows.map(({ id }) => id) } },
          data: {
            status: "expired",
            payload: Prisma.JsonNull,
            storageKey: null,
            encryptionIv: null,
            encryptionAuthTag: null,
            encryptionKeyVersion: null,
            downloadTokenHash: null,
            downloadTokenExpiresAt: null,
          },
        });
        await updateLifecycleProgress(job.id, {
          incrementProcessedItems: rows.length,
        });
        return;
      }
    }
    await advance(job.id, "invitations");
    return;
  }

  if (job.phase === "invitations") {
    const current = await policy("invitations");
    if (current?.enabled) {
      const before = cutoff(current.retentionDays);
      const rows = await prisma.workspaceInvite.findMany({
        where: {
          OR: [{ revokedAt: { lt: before } }, { expiresAt: { lt: before } }],
        },
        select: { id: true },
        take: BATCH,
      });
      if (rows.length) {
        await prisma.workspaceInvite.deleteMany({
          where: { id: { in: rows.map(({ id }) => id) } },
        });
        await updateLifecycleProgress(job.id, { incrementProcessedItems: rows.length });
        return;
      }
    }
    await advance(job.id, "sessions");
    return;
  }

  if (job.phase === "sessions") {
    const current = await policy("session_history");
    if (current?.enabled) {
      const before = cutoff(current.retentionDays);
      const rows = await prisma.userSession.findMany({
        where: {
          OR: [{ revokedAt: { lt: before } }, { expiresAt: { lt: before } }],
        },
        select: { id: true },
        take: BATCH,
      });
      if (rows.length) {
        await prisma.userSession.deleteMany({
          where: { id: { in: rows.map(({ id }) => id) } },
        });
        await updateLifecycleProgress(job.id, { incrementProcessedItems: rows.length });
        return;
      }
    }
    await advance(job.id, "reports");
    return;
  }

  if (job.phase === "reports") {
    const current = await policy("reports");
    if (current?.enabled) {
      const rows = await prisma.dmReport.findMany({
        where: {
          status: { in: ["resolved", "dismissed"] },
          createdAt: { lt: cutoff(current.retentionDays) },
        },
        select: { id: true },
        take: BATCH,
      });
      if (rows.length) {
        await prisma.dmReport.deleteMany({
          where: { id: { in: rows.map(({ id }) => id) } },
        });
        await updateLifecycleProgress(job.id, { incrementProcessedItems: rows.length });
        return;
      }
    }
    await advance(job.id, "audit_logs");
    return;
  }

  if (job.phase === "audit_logs") {
    const current = await policy("audit_logs");
    if (current?.enabled) {
      const protectedPrefixes = Array.isArray(current.protectedActionPrefixes)
        ? current.protectedActionPrefixes.filter(
            (value): value is string => typeof value === "string",
          )
        : [];
      const rows = await prisma.auditEvent.findMany({
        where: {
          createdAt: { lt: cutoff(current.retentionDays) },
          AND: protectedPrefixes.map((prefix) => ({
            action: { not: { startsWith: prefix } },
          })),
        },
        select: { id: true },
        orderBy: { createdAt: "asc" },
        take: BATCH,
      });
      if (rows.length) {
        await prisma.auditEvent.deleteMany({
          where: { id: { in: rows.map(({ id }) => id) } },
        });
        await updateLifecycleProgress(job.id, { incrementProcessedItems: rows.length });
        return;
      }
    }
    await advance(job.id, "notifications");
    return;
  }

  if (job.phase === "notifications") {
    const removed = await cleanupExpiredNotifications(BATCH);
    if (removed > 0) {
      await updateLifecycleProgress(job.id, { incrementProcessedItems: removed });
      return;
    }
    await advance(job.id, "message_tombstones");
    return;
  }

  if (job.phase === "message_tombstones") {
    const current = await policy("deleted_message_tombstones");
    if (current?.enabled) {
      const before = cutoff(current.retentionDays);
      const encrypted = toEncryptedMessageFields("[deleted]");
      const channel = await prisma.message.findMany({
        where: { deletedAt: { lt: before }, retentionRedactedAt: null },
        select: { id: true },
        take: BATCH,
      });
      if (channel.length) {
        await prisma.message.updateMany({
          where: { id: { in: channel.map(({ id }) => id) } },
          data: { ...encrypted, retentionRedactedAt: new Date() },
        });
        await updateLifecycleProgress(job.id, { incrementProcessedItems: channel.length });
        return;
      }
      const direct = await prisma.dmMessage.findMany({
        where: { deletedAt: { lt: before }, retentionRedactedAt: null },
        select: { id: true },
        take: BATCH,
      });
      if (direct.length) {
        await prisma.dmMessage.updateMany({
          where: { id: { in: direct.map(({ id }) => id) } },
          data: { ...encrypted, searchText: null, retentionRedactedAt: new Date() },
        });
        await updateLifecycleProgress(job.id, { incrementProcessedItems: direct.length });
        return;
      }
      const conversation = await prisma.conversationMessage.findMany({
        where: { deletedAt: { lt: before }, retentionRedactedAt: null },
        select: { id: true },
        take: BATCH,
      });
      if (conversation.length) {
        await prisma.conversationMessage.updateMany({
          where: { id: { in: conversation.map(({ id }) => id) } },
          data: { ...encrypted, retentionRedactedAt: new Date() },
        });
        await updateLifecycleProgress(job.id, {
          incrementProcessedItems: conversation.length,
        });
        return;
      }
    }
    await advance(job.id, "media");
    return;
  }

  if (job.phase === "media") {
    const current = await policy("files");
    const result = current?.enabled
      ? await runMediaCleanup({ dryRun: false, batchLimit: BATCH })
      : null;
    await advance(
      job.id,
      "backups",
      JSON.parse(JSON.stringify({ media: result ?? "disabled" })) as Prisma.InputJsonValue,
    );
    return;
  }

  if (job.phase === "backups") {
    const current = await policy("backups");
    const deletedBackups = current?.enabled ? await applyRetention() : [];
    await completeLifecycleJob(job.id, {
      result: "completed",
      deletedBackups,
      operationalLogs: "External application logs use the deployment log retention setting",
    });
  }
}
