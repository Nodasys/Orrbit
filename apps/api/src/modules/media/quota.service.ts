import type { MediaQuotaScope, Prisma } from "@prisma/client";
import { MEDIA_CATEGORIES } from "@orrbit/shared";
import type { MediaQuotaDTO, MediaStorageMetricsDTO } from "@orrbit/shared";
import { env } from "../../config/env.js";
import { TooManyRequestsError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { increment } from "../../lib/metrics.js";

type Tx = Prisma.TransactionClient;
type Scope = { scopeType: MediaQuotaScope; scopeId: string };

const SERVER_SCOPE: Scope = { scopeType: "server", scopeId: "global" };

function quotaScopes(userId: string, workspaceId?: string | null): Scope[] {
  const scopes: Scope[] = [
    SERVER_SCOPE,
    { scopeType: "user", scopeId: userId },
  ];
  if (workspaceId) scopes.push({ scopeType: "workspace", scopeId: workspaceId });
  return scopes.sort((a, b) =>
    `${a.scopeType}:${a.scopeId}`.localeCompare(`${b.scopeType}:${b.scopeId}`),
  );
}

async function lockScopes(tx: Tx, scopes: Scope[]): Promise<void> {
  for (const scope of scopes) {
    await tx.$queryRaw`
      SELECT 1::int AS locked
      FROM pg_advisory_xact_lock(
        hashtextextended(${`media:${scope.scopeType}:${scope.scopeId}`}, 0)
      )
    `;
    await tx.mediaQuotaUsage.upsert({
      where: { scopeType_scopeId: scope },
      create: scope,
      update: {},
    });
  }
}

function storageLimit(
  scope: Scope,
  settings: Awaited<ReturnType<typeof getMediaSettings>>,
): bigint | null {
  if (scope.scopeType === "user") return settings.maxUserStorageBytes;
  if (scope.scopeType === "workspace") return settings.maxWorkspaceStorageBytes;
  return settings.maxServerStorageBytes;
}

function dailyLimit(
  scope: Scope,
  settings: Awaited<ReturnType<typeof getMediaSettings>>,
): bigint | null {
  if (scope.scopeType === "user") return settings.maxUserDailyUploadBytes;
  if (scope.scopeType === "workspace") return settings.maxWorkspaceDailyUploadBytes;
  return null;
}

function quotaError(scope: Scope, used: bigint, reserved: bigint, limit: bigint): never {
  increment("orrbit_media_quota_rejections_total", { reason: scope.scopeType });
  throw new TooManyRequestsError(
    `${scope.scopeType === "server" ? "Server" : scope.scopeType === "workspace" ? "Workspace" : "User"} storage quota exceeded`,
    "STORAGE_QUOTA_EXCEEDED",
    {
      scope: scope.scopeType,
      usedBytes: Number(used),
      reservedBytes: Number(reserved),
      limitBytes: Number(limit),
    },
  );
}

export async function reserveUploadQuota(
  tx: Tx,
  userId: string,
  workspaceId: string | null,
  bytes: bigint,
): Promise<void> {
  const settings = await getMediaSettings(tx);
  const scopes = quotaScopes(userId, workspaceId);
  await lockScopes(tx, scopes);
  const rows = await tx.mediaQuotaUsage.findMany({
    where: { OR: scopes },
  });
  const now = new Date();

  for (const scope of scopes) {
    const row = rows.find(
      (candidate) => candidate.scopeType === scope.scopeType && candidate.scopeId === scope.scopeId,
    )!;
    const limit = storageLimit(scope, settings);
    if (limit != null && row.storedBytes + row.reservedBytes + bytes > limit) {
      quotaError(scope, row.storedBytes, row.reservedBytes, limit);
    }
    if (
      scope.scopeType === "server"
      && row.reservedBytes + bytes > settings.maxTemporaryBytes
    ) {
      quotaError(scope, row.storedBytes, row.reservedBytes, settings.maxTemporaryBytes);
    }

    const windowExpired = now.getTime() - row.uploadWindowStartedAt.getTime() >= 86_400_000;
    const windowBytes = windowExpired ? 0n : row.uploadWindowBytes;
    const windowLimit = dailyLimit(scope, settings);
    if (windowLimit != null && windowBytes + bytes > windowLimit) {
      increment("orrbit_media_quota_rejections_total", { reason: `${scope.scopeType}_daily` });
      throw new TooManyRequestsError(
        `${scope.scopeType === "workspace" ? "Workspace" : "User"} daily upload quota exceeded`,
        "UPLOAD_VOLUME_QUOTA_EXCEEDED",
        { scope: scope.scopeType, usedBytes: Number(windowBytes), limitBytes: Number(windowLimit) },
      );
    }

    await tx.mediaQuotaUsage.update({
      where: { scopeType_scopeId: scope },
      data: {
        reservedBytes: { increment: bytes },
        ...(windowExpired
          ? { uploadWindowStartedAt: now, uploadWindowBytes: bytes }
          : { uploadWindowBytes: { increment: bytes } }),
      },
    });
  }
}

export async function finalizeUploadQuota(
  tx: Tx,
  session: {
    uploaderId: string;
    workspaceId: string | null;
    reservedSizeBytes: bigint;
  },
  actualBytes: bigint,
): Promise<void> {
  const scopes = quotaScopes(session.uploaderId, session.workspaceId);
  await lockScopes(tx, scopes);
  for (const scope of scopes) {
    await tx.mediaQuotaUsage.update({
      where: { scopeType_scopeId: scope },
      data: {
        reservedBytes: { decrement: session.reservedSizeBytes },
        ...(scope.scopeType === "server"
          ? {}
          : {
              storedBytes: { increment: actualBytes },
            }),
      },
    });
  }
}

export async function releaseUploadReservation(input: {
  uploaderId: string;
  workspaceId: string | null;
  reservedSizeBytes: bigint;
}): Promise<void> {
  if (input.reservedSizeBytes <= 0n) return;
  await prisma.$transaction(async (tx) => {
    const scopes = quotaScopes(input.uploaderId, input.workspaceId);
    await lockScopes(tx, scopes);
    for (const scope of scopes) {
      await tx.$executeRaw`
        UPDATE "MediaQuotaUsage"
        SET "reservedBytes" = GREATEST(0, "reservedBytes" - ${input.reservedSizeBytes}),
            "updatedAt" = NOW()
        WHERE "scopeType" = ${scope.scopeType}::"MediaQuotaScope"
          AND "scopeId" = ${scope.scopeId}
      `;
    }
  });
}

export async function recordPhysicalBytesInTransaction(tx: Tx, delta: bigint): Promise<void> {
  if (delta === 0n) return;
  await lockScopes(tx, [SERVER_SCOPE]);
  const row = await tx.mediaQuotaUsage.findUniqueOrThrow({
    where: { scopeType_scopeId: SERVER_SCOPE },
  });
  const settings = await getMediaSettings(tx);
  if (
    delta > 0n
    && settings.maxServerStorageBytes != null
    && row.storedBytes + delta > settings.maxServerStorageBytes
  ) {
    quotaError(SERVER_SCOPE, row.storedBytes, row.reservedBytes, settings.maxServerStorageBytes);
  }
  await tx.$executeRaw`
    UPDATE "MediaQuotaUsage"
    SET "storedBytes" = GREATEST(0, "storedBytes" + ${delta}),
        "updatedAt" = NOW()
    WHERE "scopeType" = 'server'::"MediaQuotaScope" AND "scopeId" = 'global'
  `;
}

export async function recordPhysicalBytes(delta: bigint): Promise<void> {
  if (delta === 0n) return;
  await prisma.$transaction((tx) => recordPhysicalBytesInTransaction(tx, delta));
}

export async function reconcileMediaQuotaUsage(): Promise<void> {
  const [users, workspaces, blobs, reservations] = await Promise.all([
    prisma.mediaAttachment.groupBy({
      by: ["uploaderId"],
      where: { deletedAt: null, retentionState: { not: "deleted" } },
      _sum: { originalSizeBytes: true },
    }),
    prisma.mediaAttachment.groupBy({
      by: ["workspaceId"],
      where: { workspaceId: { not: null }, deletedAt: null, retentionState: { not: "deleted" } },
      _sum: { originalSizeBytes: true },
    }),
    prisma.mediaBlob.aggregate({
      where: { deletedAt: null },
      _sum: { sizeBytes: true },
    }),
    prisma.mediaUploadSession.groupBy({
      by: ["uploaderId", "workspaceId"],
      where: { status: { in: ["uploading", "processing"] }, expiresAt: { gt: new Date() } },
      _sum: { reservedSizeBytes: true },
    }),
  ]);

  await prisma.$transaction(async (tx) => {
    await tx.mediaQuotaUsage.updateMany({ data: { storedBytes: 0n, reservedBytes: 0n } });
    await tx.mediaQuotaUsage.upsert({
      where: { scopeType_scopeId: SERVER_SCOPE },
      create: { ...SERVER_SCOPE, storedBytes: blobs._sum.sizeBytes ?? 0n },
      update: { storedBytes: blobs._sum.sizeBytes ?? 0n },
    });
    for (const row of users) {
      await tx.mediaQuotaUsage.upsert({
        where: { scopeType_scopeId: { scopeType: "user", scopeId: row.uploaderId } },
        create: {
          scopeType: "user",
          scopeId: row.uploaderId,
          storedBytes: row._sum.originalSizeBytes ?? 0n,
        },
        update: { storedBytes: row._sum.originalSizeBytes ?? 0n },
      });
    }
    for (const row of workspaces) {
      if (!row.workspaceId) continue;
      await tx.mediaQuotaUsage.upsert({
        where: { scopeType_scopeId: { scopeType: "workspace", scopeId: row.workspaceId } },
        create: {
          scopeType: "workspace",
          scopeId: row.workspaceId,
          storedBytes: row._sum.originalSizeBytes ?? 0n,
        },
        update: { storedBytes: row._sum.originalSizeBytes ?? 0n },
      });
    }
    for (const row of reservations) {
      const bytes = row._sum.reservedSizeBytes ?? 0n;
      for (const scope of quotaScopes(row.uploaderId, row.workspaceId)) {
        await tx.mediaQuotaUsage.upsert({
          where: { scopeType_scopeId: scope },
          create: { ...scope, reservedBytes: bytes },
          update: { reservedBytes: { increment: bytes } },
        });
      }
    }
  });
}

export async function getMediaSettings(client: Pick<typeof prisma, "mediaStorageSettings"> = prisma) {
  const existing = await client.mediaStorageSettings.findFirst();
  if (existing) return existing;
  return client.mediaStorageSettings.create({ data: {} });
}

async function usage(scopeType: MediaQuotaScope, scopeId: string) {
  return prisma.mediaQuotaUsage.findUnique({
    where: { scopeType_scopeId: { scopeType, scopeId } },
  });
}

export async function getQuotaForUser(
  userId: string,
  workspaceId?: string | null,
): Promise<MediaQuotaDTO> {
  const settings = await getMediaSettings();
  const [userUsage, workspaceUsage, serverUsage] = await Promise.all([
    usage("user", userId),
    workspaceId ? usage("workspace", workspaceId) : null,
    usage("server", "global"),
  ]);
  const byCategory = Object.fromEntries(MEDIA_CATEGORIES.map((category) => [category, 0])) as Record<
    (typeof MEDIA_CATEGORIES)[number],
    number
  >;
  const grouped = await prisma.mediaAttachment.groupBy({
    by: ["mediaCategory"],
    where: { uploaderId: userId, deletedAt: null },
    _sum: { originalSizeBytes: true },
  });
  for (const row of grouped) {
    byCategory[row.mediaCategory] = Number(row._sum.originalSizeBytes ?? 0);
  }

  const [compression, dedup, queuedJobs, failedJobs] = await Promise.all([
    prisma.mediaAttachment.findMany({
      where: { uploaderId: userId, deletedAt: null, optimizedSizeBytes: { not: null } },
      select: { originalSizeBytes: true, optimizedSizeBytes: true },
    }),
    prisma.mediaBlob.aggregate({
      where: { deletedAt: null, referenceCount: { gt: 1 } },
      _sum: { sizeBytes: true },
    }),
    prisma.mediaProcessingJob.count({ where: { status: { in: ["queued", "processing"] } } }),
    prisma.mediaProcessingJob.count({ where: { status: "failed" } }),
  ]);
  const savedByCompressionBytes = compression.reduce(
    (sum, item) =>
      sum + Number(
        item.optimizedSizeBytes != null && item.optimizedSizeBytes < item.originalSizeBytes
          ? item.originalSizeBytes - item.optimizedSizeBytes
          : 0n,
      ),
    0,
  );

  return {
    usedBytes: Number(userUsage?.storedBytes ?? 0n),
    reservedBytes: Number(userUsage?.reservedBytes ?? 0n),
    maxUserBytes: settings.maxUserStorageBytes != null ? Number(settings.maxUserStorageBytes) : null,
    workspaceUsedBytes: Number(workspaceUsage?.storedBytes ?? 0n),
    workspaceReservedBytes: Number(workspaceUsage?.reservedBytes ?? 0n),
    maxWorkspaceBytes:
      settings.maxWorkspaceStorageBytes != null ? Number(settings.maxWorkspaceStorageBytes) : null,
    maxServerBytes:
      settings.maxServerStorageBytes != null ? Number(settings.maxServerStorageBytes) : null,
    serverUsedBytes: Number(serverUsage?.storedBytes ?? 0n),
    byCategory,
    savedByCompressionBytes,
    savedByDedupBytes: Number(dedup._sum.sizeBytes ?? 0n),
    queuedJobs,
    failedJobs,
  };
}

export async function getStorageMetrics(
  userId: string,
  workspaceId?: string | null,
): Promise<MediaStorageMetricsDTO> {
  const [quota, settings, orphaned, server] = await Promise.all([
    getQuotaForUser(userId, workspaceId),
    getMediaSettings(),
    prisma.mediaBlob.aggregate({
      where: { deletedAt: null, referenceCount: { lte: 0 } },
      _sum: { sizeBytes: true },
    }),
    usage("server", "global"),
  ]);
  const warningPercent = settings.storageWarningPercent || env.STORAGE_QUOTA_WARNING_PERCENT;
  return {
    ...quota,
    temporaryBytes: Number(server?.reservedBytes ?? 0n),
    orphanedBytes: Number(orphaned._sum.sizeBytes ?? 0n),
    warningPercent,
    nearFull:
      quota.maxServerBytes != null
        ? quota.serverUsedBytes / quota.maxServerBytes >= warningPercent / 100
        : false,
  };
}
