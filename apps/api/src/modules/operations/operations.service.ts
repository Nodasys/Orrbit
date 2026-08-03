import { statfs } from "node:fs/promises";
import { cpus, freemem, loadavg, totalmem } from "node:os";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { INSTANCE_PERMISSIONS } from "@orrbit/shared";
import type { Prisma } from "@prisma/client";
import type { FastifyRequest } from "fastify";
import { env, isProd } from "../../config/env.js";
import { AppError, ForbiddenError, UnauthorizedError } from "../../lib/errors.js";
import { requireInstancePermission } from "../../lib/instance-authorization.js";
import { gauge, metricSnapshot } from "../../lib/metrics.js";
import { verifyPassword } from "../../lib/password.js";
import { prisma } from "../../lib/prisma.js";
import { redis } from "../../lib/redis.js";
import { recordSecurityAudit } from "../../lib/security-audit.js";
import { getInstalledVersion } from "../../lib/version.js";
import { getIO } from "../../websocket/emitter.js";
import { verifyLoginTwoFactor } from "../auth/two-factor.service.js";
import { getBackupRuntime, listBackups } from "./backup.service.js";

const moduleRoot = dirname(fileURLToPath(import.meta.url));
const storageRoot = resolve(moduleRoot, "../../..", env.STORAGE_LOCAL_DIR);
const STATE_CACHE_MS = 1_000;
const OVERVIEW_CACHE_MS = 10_000;
let cachedState: { value: Awaited<ReturnType<typeof loadState>>; at: number } | null = null;
let cachedOverview: { value: Awaited<ReturnType<typeof buildOverview>>; at: number } | null = null;

function origin(request: FastifyRequest): {
  ipAddress: string;
  userAgent?: string;
} {
  const agent = request.headers["user-agent"];
  return {
    ipAddress: request.ip,
    userAgent: Array.isArray(agent) ? agent[0] : agent,
  };
}

export async function requireOperator(
  request: FastifyRequest,
  permission: string = INSTANCE_PERMISSIONS.VIEW_DIAGNOSTICS,
): Promise<void> {
  if (env.OPERATOR_ALLOWED_IPS.length > 0 && !env.OPERATOR_ALLOWED_IPS.includes(request.ip)) {
    throw new ForbiddenError("Operator tools are not available from this network");
  }
  await requireInstancePermission(request, permission);
}

export async function requireOperatorReauthentication(
  request: FastifyRequest,
  input: { password: string; code?: string },
  permission: string,
): Promise<string> {
  await requireOperator(request, permission);
  const userId = request.authUser!.id;
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { passwordHash: true, twoFactorEnabled: true },
  });
  if (!user || !(await verifyPassword(user.passwordHash, input.password))) {
    throw new UnauthorizedError("Operator reauthentication failed");
  }
  if (isProd && !user.twoFactorEnabled) {
    throw new ForbiddenError("Enable two-factor authentication before using operator actions");
  }
  if (user.twoFactorEnabled && (!input.code || !(await verifyLoginTwoFactor(userId, input.code)))) {
    throw new UnauthorizedError("A valid two-factor code is required");
  }
  return userId;
}

async function loadState() {
  return prisma.operationalState.upsert({
    where: { id: "default" },
    create: { id: "default" },
    update: {},
  });
}

export async function getOperationalState() {
  if (cachedState && Date.now() - cachedState.at < STATE_CACHE_MS) return cachedState.value;
  const value = await loadState();
  cachedState = { value, at: Date.now() };
  return value;
}

export async function assertWritesAllowed(): Promise<void> {
  const state = await getOperationalState();
  if (state.maintenanceMode) {
    throw new AppError(
      503,
      "MAINTENANCE_MODE",
      state.maintenanceMessage ?? "Orrbit is in maintenance mode",
      {
        retryable: true,
        estimatedEndAt: state.maintenanceEstimatedAt?.toISOString() ?? null,
      },
    );
  }
}

export async function setMaintenance(
  request: FastifyRequest,
  input: {
    enabled: boolean;
    message?: string;
    estimatedEndAt?: string | null;
    password: string;
    code?: string;
  },
) {
  const userId = await requireOperatorReauthentication(
    request,
    input,
    INSTANCE_PERMISSIONS.MANAGE_STATUS_MAINTENANCE,
  );
  const state = await prisma.operationalState.upsert({
    where: { id: "default" },
    create: {
      id: "default",
      maintenanceMode: input.enabled,
      maintenanceMessage: input.message?.trim().slice(0, 300) || null,
      maintenanceEstimatedAt: input.estimatedEndAt ? new Date(input.estimatedEndAt) : null,
      nonEssentialJobsPaused: input.enabled,
      updatedByUserId: userId,
    },
    update: {
      maintenanceMode: input.enabled,
      maintenanceMessage: input.message?.trim().slice(0, 300) || null,
      maintenanceEstimatedAt: input.estimatedEndAt ? new Date(input.estimatedEndAt) : null,
      nonEssentialJobsPaused: input.enabled,
      updatedByUserId: userId,
    },
  });
  cachedState = { value: state, at: Date.now() };
  await recordSecurityAudit({
    userId,
    action: "operator.maintenance_changed",
    ...origin(request),
    metadata: { enabled: input.enabled, estimatedEndAt: input.estimatedEndAt ?? null },
  });
  return state;
}

async function reconcileAlert(input: {
  key: string;
  active: boolean;
  severity: "warning" | "critical";
  title: string;
  remediation: string;
  details?: Record<string, unknown>;
}): Promise<void> {
  const existing = await prisma.operationalAlert.findUnique({ where: { key: input.key } });
  const now = new Date();
  let notifyStatus = alertNotificationTransition(
    existing
      ? {
          status: existing.status,
          severity: existing.severity,
          lastNotifiedAt: existing.lastNotifiedAt,
        }
      : null,
    input.active,
    input.severity,
    now,
    env.ALERT_COOLDOWN_MINUTES,
  );
  if (input.active) {
    await prisma.operationalAlert.upsert({
      where: { key: input.key },
      create: {
        key: input.key,
        severity: input.severity,
        title: input.title,
        remediation: input.remediation,
        details: (input.details ?? {}) as Prisma.InputJsonValue,
        lastNotifiedAt: notifyStatus ? now : null,
      },
      update: {
        severity: input.severity,
        status: "active",
        title: input.title,
        remediation: input.remediation,
        details: (input.details ?? {}) as Prisma.InputJsonValue,
        lastSeenAt: new Date(),
        recoveredAt: null,
        ...(notifyStatus ? { lastNotifiedAt: now } : {}),
      },
    });
  } else if (existing?.status === "active") {
    notifyStatus = "recovered";
    await prisma.operationalAlert.update({
      where: { key: input.key },
      data: { status: "recovered", recoveredAt: now, lastSeenAt: now, lastNotifiedAt: now },
    });
  }
  if (notifyStatus && env.ALERT_WEBHOOK_URL) {
    await fetch(env.ALERT_WEBHOOK_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        source: "Orrbit",
        key: input.key,
        status: notifyStatus,
        severity: input.severity,
        title: input.title,
        remediation: input.remediation,
        at: now.toISOString(),
      }),
      signal: AbortSignal.timeout(5_000),
    }).catch(() => undefined);
  }
}

export function alertNotificationTransition(
  existing: { status: string; severity: string; lastNotifiedAt: Date | null } | null,
  active: boolean,
  severity: string,
  now: Date,
  cooldownMinutes: number,
): "active" | "recovered" | null {
  if (!active) return existing?.status === "active" ? "recovered" : null;
  if (!existing || existing.status !== "active") return "active";
  const cooldownPassed =
    !existing.lastNotifiedAt ||
    now.getTime() - existing.lastNotifiedAt.getTime() >= cooldownMinutes * 60_000;
  return existing.severity !== severity && cooldownPassed ? "active" : null;
}

async function buildOverview() {
  const databaseStarted = performance.now();
  const [
    database,
    redisResult,
    storage,
    backups,
    state,
    jobs,
    sync,
    migrations,
    updates,
    incidents,
    recentErrors,
    queues,
    mediaState,
  ] = await Promise.all([
    prisma.$queryRaw<Array<{ size: bigint; connections: bigint }>>`
        SELECT pg_database_size(current_database()) AS size,
          (SELECT COUNT(*) FROM pg_stat_activity WHERE datname = current_database()) AS connections
      `
      .then((rows) => ({
        ok: true,
        latencyMs: Math.round(performance.now() - databaseStarted),
        sizeBytes: Number(rows[0]?.size ?? 0),
        activeConnections: Number(rows[0]?.connections ?? 0),
      }))
      .catch((error) => ({
        ok: false,
        latencyMs: Math.round(performance.now() - databaseStarted),
        error: error instanceof Error ? error.message : "Unavailable",
      })),
    (async () => {
      const started = performance.now();
      try {
        const [pong, info] = await Promise.all([redis.ping(), redis.info("memory")]);
        const memory = Number(info.match(/used_memory:(\d+)/)?.[1] ?? 0);
        return {
          ok: pong === "PONG",
          latencyMs: Math.round(performance.now() - started),
          memoryBytes: memory,
        };
      } catch (error) {
        return {
          ok: false,
          latencyMs: Math.round(performance.now() - started),
          error: error instanceof Error ? error.message : "Unavailable",
        };
      }
    })(),
    statfs(storageRoot)
      .then((fs) => ({
        ok: true,
        totalBytes: fs.blocks * fs.bsize,
        freeBytes: fs.bavail * fs.bsize,
      }))
      .catch(() => ({ ok: false, totalBytes: 0, freeBytes: 0 })),
    listBackups(),
    getOperationalState(),
    prisma.mediaProcessingJob.groupBy({ by: ["status"], _count: true }),
    prisma.syncEvent.aggregate({
      where: { publishedAt: null },
      _count: true,
      _min: { createdAt: true },
    }),
    prisma.$queryRaw<Array<{ migration_name: string; finished_at: Date }>>`
        SELECT migration_name, finished_at FROM "_prisma_migrations"
        WHERE rolled_back_at IS NULL AND finished_at IS NOT NULL
        ORDER BY finished_at DESC LIMIT 1
      `,
    prisma.updateHistoryEntry.findMany({ orderBy: { startedAt: "desc" }, take: 10 }),
    prisma.statusIncident.findMany({
      where: { lifecycle: { not: "resolved" } },
      orderBy: { updatedAt: "desc" },
      take: 10,
      select: { id: true, title: true, lifecycle: true, updatedAt: true },
    }),
    prisma.securityAuditLog.findMany({
      where: { action: "application.error" },
      orderBy: { createdAt: "desc" },
      take: 10,
      select: { id: true, metadata: true, createdAt: true },
    }),
    Promise.all([
      redis.llen("orrbit:media:jobs").catch(() => 0),
      redis.llen("orrbit:bulk:jobs").catch(() => 0),
      redis.llen("orrbit:scheduled:jobs").catch(() => 0),
    ]),
    Promise.all([
      prisma.mediaUploadSession.count({
        where: { status: { in: ["uploading", "processing"] }, expiresAt: { gt: new Date() } },
      }),
      prisma.mediaUploadSession.count({
        where: { status: { in: ["uploading", "processing"] }, expiresAt: { lt: new Date() } },
      }),
      prisma.mediaAttachment.count({
        where: { status: "quarantined", deletedAt: null },
      }),
      prisma.dmReport.count({ where: { status: { in: ["pending", "reviewing"] } } }),
      prisma.mediaQuotaUsage.findUnique({
        where: { scopeType_scopeId: { scopeType: "server", scopeId: "global" } },
        select: { storedBytes: true, reservedBytes: true },
      }),
    ]),
  ]);

  const latestBackup = backups[0] ?? null;
  const backupAgeHours = latestBackup
    ? (Date.now() - new Date(latestBackup.createdAt).getTime()) / 3_600_000
    : null;
  const freeRatio = storage.ok && storage.totalBytes ? storage.freeBytes / storage.totalBytes : 0;
  const queuedJobs = jobs.find((item) => item.status === "queued")?._count ?? 0;
  const failedJobs = jobs.find((item) => item.status === "failed")?._count ?? 0;
  const checks = [
    {
      key: "backup.stale",
      active: !latestBackup || (backupAgeHours ?? Infinity) > env.BACKUP_RPO_HOURS,
      severity: "critical" as const,
      title: "No recent verified backup",
      remediation: "Run and verify a backup, then confirm its off-host copy.",
      details: { ageHours: backupAgeHours },
    },
    {
      key: "backup.restore_test",
      active: !latestBackup?.lastRestoreTest || latestBackup.lastRestoreTest.result !== "passed",
      severity: "critical" as const,
      title: "Latest backup has no successful restore test",
      remediation: "Run an isolated restore test from the operator dashboard.",
    },
    {
      key: "backup.off_host",
      active: !latestBackup?.remoteCopiedAt,
      severity: "critical" as const,
      title: "No verified off-host backup copy",
      remediation: "Configure BACKUP_REMOTE_DEST on storage outside this server and run a backup.",
    },
    {
      key: "storage.low",
      active: !storage.ok || freeRatio < 0.1,
      severity: "critical" as const,
      title: "Storage critically low or unavailable",
      remediation: "Free space or expand the data volume before writes fail.",
      details: { freeRatio },
    },
    {
      key: "redis.unavailable",
      active: !redisResult.ok,
      severity: "warning" as const,
      title: "Redis unavailable",
      remediation: "Restore Redis; durable jobs remain in PostgreSQL and will be re-queued.",
    },
    {
      key: "sync.lag",
      active: Boolean(sync._min.createdAt && Date.now() - sync._min.createdAt.getTime() > 60_000),
      severity: "warning" as const,
      title: "Synchronization publisher lagging",
      remediation: "Inspect API logs and PostgreSQL load.",
      details: { unpublished: sync._count },
    },
    {
      key: "media.backlog",
      active: queuedJobs > 100 || failedJobs > 0,
      severity: failedJobs > 0 ? ("critical" as const) : ("warning" as const),
      title: "Media processing backlog",
      remediation: "Inspect failed jobs and media-worker health.",
      details: { queuedJobs, failedJobs },
    },
  ];
  await Promise.all(checks.map(reconcileAlert));
  const alerts = await prisma.operationalAlert.findMany({
    orderBy: [{ status: "asc" }, { severity: "asc" }, { lastSeenAt: "desc" }],
    take: 50,
  });
  const sockets = getIO()?.engine.clientsCount ?? 0;
  gauge("orrbit_websocket_connections", sockets);
  gauge("orrbit_media_jobs", queuedJobs, { status: "queued" });
  gauge("orrbit_sync_unpublished_events", sync._count);
  gauge("orrbit_storage_free_bytes", storage.freeBytes);
  gauge("orrbit_database_size_bytes", "sizeBytes" in database ? database.sizeBytes : 0);

  return {
    generatedAt: new Date().toISOString(),
    version: getInstalledVersion(),
    database,
    redis: redisResult,
    storage,
    websocket: { activeConnections: sockets },
    jobs: {
      queued: queuedJobs,
      failed: failedJobs,
      redisQueues: { media: queues[0], bulk: queues[1], scheduled: queues[2] },
    },
    media: {
      activeUploads: mediaState[0],
      abandonedUploads: mediaState[1],
      quarantinedAttachments: mediaState[2],
      pendingReports: mediaState[3],
      trackedStoredBytes: Number(mediaState[4]?.storedBytes ?? 0n),
      trackedReservedBytes: Number(mediaState[4]?.reservedBytes ?? 0n),
    },
    resources: {
      cpuCount: cpus().length,
      loadAverage: loadavg(),
      memoryTotalBytes: totalmem(),
      memoryFreeBytes: freemem(),
      processMemoryBytes: process.memoryUsage().rss,
    },
    synchronization: {
      unpublished: sync._count,
      oldestUnpublishedAt: sync._min.createdAt?.toISOString() ?? null,
    },
    backup: {
      ...getBackupRuntime(),
      configuredRpoHours: env.BACKUP_RPO_HOURS,
      configuredRtoMinutes: env.BACKUP_RTO_MINUTES,
      measuredRestoreMinutes: latestBackup?.lastRestoreTest
        ? Math.ceil(latestBackup.lastRestoreTest.durationMs / 60_000)
        : null,
      latest: latestBackup,
      offHostConfigured: Boolean(env.BACKUP_REMOTE_DEST),
    },
    maintenance: {
      enabled: state.maintenanceMode,
      message: state.maintenanceMessage,
      estimatedEndAt: state.maintenanceEstimatedAt?.toISOString() ?? null,
      nonEssentialJobsPaused: state.nonEssentialJobsPaused,
    },
    migration: migrations[0]
      ? { name: migrations[0].migration_name, appliedAt: migrations[0].finished_at.toISOString() }
      : null,
    deployments: updates.map((row) => ({
      id: row.id,
      previousVersion: row.previousVersion,
      targetVersion: row.targetVersion,
      status: row.status,
      startedAt: row.startedAt.toISOString(),
      completedAt: row.completedAt?.toISOString() ?? null,
    })),
    incidents: incidents.map((incident) => ({
      id: incident.id,
      title: incident.title,
      lifecycle: incident.lifecycle,
      updatedAt: incident.updatedAt.toISOString(),
    })),
    recentErrors: recentErrors.map((entry) => ({
      id: entry.id,
      at: entry.createdAt.toISOString(),
      metadata: entry.metadata,
    })),
    alerts: alerts.map((alert) => ({
      key: alert.key,
      severity: alert.severity,
      status: alert.status,
      title: alert.title,
      remediation: alert.remediation,
      firstSeenAt: alert.firstSeenAt.toISOString(),
      lastSeenAt: alert.lastSeenAt.toISOString(),
      recoveredAt: alert.recoveredAt?.toISOString() ?? null,
    })),
    metrics: metricSnapshot(),
  };
}

export async function getOperationsOverview(force = false) {
  if (!force && cachedOverview && Date.now() - cachedOverview.at < OVERVIEW_CACHE_MS) {
    return cachedOverview.value;
  }
  const value = await buildOverview();
  cachedOverview = { value, at: Date.now() };
  return value;
}

export async function areNonEssentialJobsPaused(): Promise<boolean> {
  return (await getOperationalState()).nonEssentialJobsPaused;
}

export async function auditOperatorAction(
  request: FastifyRequest,
  action: string,
  target: string,
  result: "success" | "failure",
  reason?: string,
): Promise<void> {
  await recordSecurityAudit({
    userId: request.authUser?.id,
    action,
    ...origin(request),
    metadata: { target, result, reason: reason?.slice(0, 300) },
  });
}
