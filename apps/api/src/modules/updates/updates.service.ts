import type {
  UpdateAvailabilityDTO,
  UpdateConfigDTO,
  UpdateHistoryEntryDTO,
  UpdateProgressDTO,
} from "@orrbit/shared";
import { selectUpdateChannelSchema, updateCancelSchema, updateInstallSchema } from "@orrbit/shared";
import { BadRequestError, ServiceUnavailableError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { isUpdateAdministrator, requireUpdateAdministrator } from "../../lib/update-admin.js";
import { UpdaterClientError, updaterClient } from "../../lib/updater-client.js";
import { emitUpdateProgress } from "../../websocket/emitter.js";

const CRITICAL_STATES = new Set([
  "creating_backup",
  "downloading",
  "verifying",
  "installing",
  "restarting",
  "validating",
  "rollback_started",
]);

let progressPoller: ReturnType<typeof setInterval> | null = null;
let lastEmittedOperationId: string | null = null;

async function syncHistoryEntry(progress: UpdateProgressDTO, userId: string): Promise<void> {
  if (!["completed", "failed", "rollback_completed", "cancelled"].includes(progress.state)) {
    return;
  }

  const existing = await prisma.updateHistoryEntry.findFirst({
    where: { diagnosticReference: progress.operationId },
  });
  if (existing) return;

  const status =
    progress.state === "completed"
      ? "completed"
      : progress.state === "rollback_completed"
        ? "rollback_completed"
        : progress.state === "cancelled"
          ? "cancelled"
          : progress.rollbackStatus === "failed"
            ? "rollback_failed"
            : "failed";

  await prisma.updateHistoryEntry.create({
    data: {
      previousVersion: progress.previousVersion ?? "unknown",
      targetVersion: progress.targetVersion ?? "unknown",
      channel: "stable",
      status,
      initiatedByUserId: userId,
      backupId: null,
      failureStage: progress.failureStage,
      rollbackStatus: progress.rollbackStatus ?? "none",
      diagnosticReference: progress.operationId,
      startedAt: new Date(progress.startedAt),
      completedAt: new Date(progress.updatedAt),
    },
  });
}

function ensureWorkerAvailable(error: unknown): never {
  if (error instanceof UpdaterClientError && error.status === 503) {
    throw new ServiceUnavailableError("Instance updates are not available on this deployment");
  }
  throw error;
}

export async function getUpdateAccess(userId: string): Promise<{
  allowed: boolean;
  serviceAvailable: boolean;
}> {
  const allowed = await isUpdateAdministrator(userId);
  let serviceAvailable = false;
  try {
    await updaterClient.getVersion();
    serviceAvailable = true;
  } catch (error) {
    if (!(error instanceof UpdaterClientError)) throw error;
  }
  return { allowed, serviceAvailable };
}

export async function getUpdateAvailability(userId: string): Promise<UpdateAvailabilityDTO> {
  await requireUpdateAdministrator(userId);
  try {
    return await updaterClient.getAvailability();
  } catch (error) {
    ensureWorkerAvailable(error);
  }
}

export async function getUpdateConfig(userId: string): Promise<UpdateConfigDTO> {
  await requireUpdateAdministrator(userId);
  try {
    return await updaterClient.getConfig();
  } catch (error) {
    ensureWorkerAvailable(error);
  }
}

export async function updateReleaseChannel(
  userId: string,
  channel: UpdateConfigDTO["channel"],
): Promise<UpdateConfigDTO> {
  await requireUpdateAdministrator(userId);
  selectUpdateChannelSchema.parse({ channel });
  try {
    return await updaterClient.patchConfig({ channel });
  } catch (error) {
    ensureWorkerAvailable(error);
  }
}

export async function checkForUpdates(
  userId: string,
  force = false,
): Promise<UpdateAvailabilityDTO> {
  await requireUpdateAdministrator(userId);
  try {
    return await updaterClient.check(force);
  } catch (error) {
    ensureWorkerAvailable(error);
  }
}

export async function getCurrentOperation(userId: string): Promise<UpdateProgressDTO> {
  await requireUpdateAdministrator(userId);
  try {
    const operation = await updaterClient.getOperation();
    if (operation.state !== "idle") {
      emitUpdateProgress(userId, operation);
    }
    return operation;
  } catch (error) {
    ensureWorkerAvailable(error);
  }
}

function startProgressPoller(userId: string): void {
  if (progressPoller) return;
  progressPoller = setInterval(() => {
    void updaterClient
      .getOperation()
      .then(async (operation) => {
        emitUpdateProgress(userId, operation);
        if (operation.operationId !== lastEmittedOperationId) {
          lastEmittedOperationId = operation.operationId;
        }
        if (
          ["completed", "failed", "rollback_completed", "cancelled", "idle"].includes(
            operation.state,
          )
        ) {
          await syncHistoryEntry(operation, userId).catch(() => undefined);
          if (progressPoller) {
            clearInterval(progressPoller);
            progressPoller = null;
          }
        }
      })
      .catch(() => {
        if (progressPoller) {
          clearInterval(progressPoller);
          progressPoller = null;
        }
      });
  }, 1500);
}

export async function startUpdateInstall(
  userId: string,
  input: unknown,
): Promise<UpdateProgressDTO> {
  await requireUpdateAdministrator(userId);
  const body = updateInstallSchema.parse(input);
  try {
    const current = await updaterClient.getOperation();
    if (CRITICAL_STATES.has(current.state)) {
      throw new BadRequestError("An update is already in progress");
    }
    const progress = await updaterClient.install(body.targetVersion, body.channel);
    startProgressPoller(userId);
    emitUpdateProgress(userId, progress);
    return progress;
  } catch (error) {
    if (error instanceof BadRequestError) throw error;
    ensureWorkerAvailable(error);
  }
}

export async function cancelUpdateDownload(
  userId: string,
  input: unknown,
): Promise<UpdateProgressDTO> {
  await requireUpdateAdministrator(userId);
  const body = updateCancelSchema.parse(input);
  try {
    return await updaterClient.cancel(body.operationId);
  } catch (error) {
    ensureWorkerAvailable(error);
  }
}

export async function listUpdateHistory(userId: string): Promise<UpdateHistoryEntryDTO[]> {
  await requireUpdateAdministrator(userId);
  try {
    const workerHistory = await updaterClient.getHistory(50);
    if (workerHistory.length > 0) return workerHistory;
  } catch {
    /* fall back to database */
  }

  const rows = await prisma.updateHistoryEntry.findMany({
    orderBy: { startedAt: "desc" },
    take: 50,
    include: {
      initiatedByUser: { select: { id: true, displayName: true, username: true } },
    },
  });

  return rows.map((row) => ({
    id: row.id,
    previousVersion: row.previousVersion,
    targetVersion: row.targetVersion,
    channel: row.channel as UpdateHistoryEntryDTO["channel"],
    status: row.status as UpdateHistoryEntryDTO["status"],
    initiatedByUserId: row.initiatedByUserId,
    initiatedByDisplayName:
      row.initiatedByUser?.displayName ?? row.initiatedByUser?.username ?? null,
    backupId: row.backupId,
    failureStage: row.failureStage,
    rollbackStatus: row.rollbackStatus as UpdateHistoryEntryDTO["rollbackStatus"],
    diagnosticReference: row.diagnosticReference,
    startedAt: row.startedAt.toISOString(),
    completedAt: row.completedAt?.toISOString() ?? null,
  }));
}
