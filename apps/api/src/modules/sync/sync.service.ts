import type { SyncEventDTO, SyncScopeKind } from "@orrbit/shared";
import type { Prisma } from "@prisma/client";
import { ForbiddenError, NotFoundError } from "../../lib/errors.js";
import { requireChannelAccess, requireWorkspaceMembership } from "../../lib/permissions.js";
import { prisma } from "../../lib/prisma.js";
import { emitDurableSyncEvent } from "../../websocket/emitter.js";

const RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

type Db = Prisma.TransactionClient | typeof prisma;

export interface AppendSyncEventInput {
  scopeKind: SyncScopeKind;
  scopeId: string;
  type: string;
  workspaceId?: string | null;
  conversationId?: string | null;
  entityType: string;
  entityId: string;
  entityVersion?: number | null;
  actorId?: string | null;
  payload?: Prisma.InputJsonObject;
}

export async function appendSyncEvent(tx: Prisma.TransactionClient, input: AppendSyncEventInput) {
  const scope = await tx.syncScope.upsert({
    where: { kind_scopeId: { kind: input.scopeKind, scopeId: input.scopeId } },
    create: { kind: input.scopeKind, scopeId: input.scopeId, nextSequence: 1n },
    update: { nextSequence: { increment: 1 } },
  });
  return tx.syncEvent.create({
    data: {
      syncScopeId: scope.id,
      sequence: scope.nextSequence,
      type: input.type,
      workspaceId: input.workspaceId ?? null,
      conversationId: input.conversationId ?? null,
      entityType: input.entityType,
      entityId: input.entityId,
      entityVersion: input.entityVersion ?? null,
      actorId: input.actorId ?? null,
      payload: input.payload ?? {},
    },
    include: { syncScope: true },
  });
}

function toDTO(row: {
  id: string;
  sequence: bigint;
  type: string;
  workspaceId: string | null;
  conversationId: string | null;
  entityType: string;
  entityId: string;
  entityVersion: number | null;
  actorId: string | null;
  payload: Prisma.JsonValue;
  schemaVersion: number;
  createdAt: Date;
  syncScope: { kind: string; scopeId: string };
}): SyncEventDTO {
  return {
    id: row.id,
    scopeKind: row.syncScope.kind as SyncScopeKind,
    scopeId: row.syncScope.scopeId,
    sequence: row.sequence.toString(),
    type: row.type,
    workspaceId: row.workspaceId,
    conversationId: row.conversationId,
    entityType: row.entityType,
    entityId: row.entityId,
    entityVersion: row.entityVersion,
    actorId: row.actorId,
    payload: row.payload as Record<string, unknown>,
    schemaVersion: row.schemaVersion,
    createdAt: row.createdAt.toISOString(),
  };
}

async function requireScopeAccess(
  db: Db,
  userId: string,
  kind: SyncScopeKind,
  scopeId: string,
): Promise<void> {
  if (kind === "user") {
    if (scopeId !== userId) throw new ForbiddenError();
    return;
  }
  void db;
  await requireWorkspaceMembership(userId, scopeId);
}

export async function dispatchSyncEvent(eventId: string): Promise<void> {
  const row = await prisma.syncEvent.findUnique({
    where: { id: eventId },
    include: { syncScope: true },
  });
  if (!row) return;
  emitDurableSyncEvent(toDTO(row));
  await prisma.syncEvent.updateMany({
    where: { id: row.id, publishedAt: null },
    data: { publishedAt: new Date() },
  });
}

export async function dispatchPendingSyncEvents(limit = 100): Promise<number> {
  const rows = await prisma.syncEvent.findMany({
    where: { publishedAt: null },
    orderBy: { createdAt: "asc" },
    take: limit,
    select: { id: true },
  });
  for (const row of rows) await dispatchSyncEvent(row.id);
  return rows.length;
}

export async function listSyncScopes(userId: string) {
  const workspaceIds = (
    await prisma.workspaceMember.findMany({
      where: { userId, workspace: { deletedAt: null } },
      select: { workspaceId: true },
    })
  ).map((row) => row.workspaceId);
  const rows = await prisma.syncScope.findMany({
    where: {
      OR: [
        { kind: "user", scopeId: userId },
        { kind: "workspace", scopeId: { in: workspaceIds } },
      ],
    },
  });
  const existing = new Map(rows.map((row) => [`${row.kind}:${row.scopeId}`, row]));
  return [
    {
      kind: "user" as const,
      scopeId: userId,
      cursor: existing.get(`user:${userId}`)?.nextSequence.toString() ?? "0",
    },
    ...workspaceIds.map((scopeId) => ({
      kind: "workspace" as const,
      scopeId,
      cursor: existing.get(`workspace:${scopeId}`)?.nextSequence.toString() ?? "0",
    })),
  ];
}

export async function listSyncEvents(
  userId: string,
  kind: SyncScopeKind,
  scopeId: string,
  after: bigint,
  limit: number,
) {
  await requireScopeAccess(prisma, userId, kind, scopeId);
  const scope = await prisma.syncScope.findUnique({
    where: { kind_scopeId: { kind, scopeId } },
  });
  if (!scope) return { events: [], cursor: "0", retainedFrom: "0" };
  const first = await prisma.syncEvent.findFirst({
    where: { syncScopeId: scope.id },
    orderBy: { sequence: "asc" },
    select: { sequence: true },
  });
  if (first && after > 0n && after < first.sequence - 1n) {
    return {
      resetRequired: true as const,
      cursor: scope.nextSequence.toString(),
      retainedFrom: first.sequence.toString(),
    };
  }
  const rows = await prisma.syncEvent.findMany({
    where: { syncScopeId: scope.id, sequence: { gt: after } },
    orderBy: { sequence: "asc" },
    take: limit,
    include: { syncScope: true },
  });
  return {
    events: rows.map(toDTO),
    cursor: scope.nextSequence.toString(),
    retainedFrom: first?.sequence.toString() ?? scope.nextSequence.toString(),
  };
}

export async function getSyncSnapshot(userId: string, kind: SyncScopeKind, scopeId: string) {
  await requireScopeAccess(prisma, userId, kind, scopeId);
  const scope = await prisma.syncScope.findUnique({
    where: { kind_scopeId: { kind, scopeId } },
  });
  if (kind === "user") {
    const [readStates, mutes] = await Promise.all([
      prisma.channelReadState.findMany({ where: { userId }, take: 500 }),
      prisma.notificationMute.findMany({ where: { userId }, take: 500 }),
    ]);
    return { cursor: scope?.nextSequence.toString() ?? "0", readStates, mutes };
  }
  const membership = await prisma.workspaceMember.findUniqueOrThrow({
    where: { workspaceId_userId: { workspaceId: scopeId, userId } },
  });
  const elevated = membership.role === "admin" || membership.role === "owner";
  const [workspace, channels, roles] = await Promise.all([
    prisma.workspace.findUniqueOrThrow({ where: { id: scopeId } }),
    prisma.channel.findMany({
      where: {
        workspaceId: scopeId,
        deletedAt: null,
        OR: [
          { type: "public" },
          elevated ? { type: "private" } : { members: { some: { userId } } },
        ],
      },
      take: 500,
    }),
    prisma.workspaceRoleDefinition.findMany({ where: { workspaceId: scopeId }, take: 200 }),
  ]);
  return { cursor: scope?.nextSequence.toString() ?? "0", workspace, channels, roles };
}

export async function confirmSyncCursor(input: {
  userId: string;
  deviceId: string;
  kind: SyncScopeKind;
  scopeId: string;
  sequence: bigint;
}): Promise<void> {
  await requireScopeAccess(prisma, input.userId, input.kind, input.scopeId);
  const scope = await prisma.syncScope.findUnique({
    where: { kind_scopeId: { kind: input.kind, scopeId: input.scopeId } },
  });
  if (!scope) {
    if (input.sequence === 0n) return;
    throw new ForbiddenError("Invalid sync cursor");
  }
  if (input.sequence > scope.nextSequence) {
    throw new ForbiddenError("Invalid sync cursor");
  }
  await prisma.syncCursor.upsert({
    where: {
      userId_deviceId_syncScopeId: {
        userId: input.userId,
        deviceId: input.deviceId,
        syncScopeId: scope.id,
      },
    },
    create: {
      userId: input.userId,
      deviceId: input.deviceId,
      syncScopeId: scope.id,
      sequence: input.sequence,
    },
    update: { sequence: input.sequence },
  });
}

export async function getSyncEntity(userId: string, entityType: string, entityId: string) {
  if (entityType === "channel") {
    await requireChannelAccess(userId, entityId);
    return prisma.channel.findUnique({ where: { id: entityId } });
  }
  if (entityType === "message") {
    const message = await prisma.message.findUnique({
      where: { id: entityId },
      select: { id: true, channelId: true, version: true, deletedAt: true, updatedAt: true },
    });
    if (!message) throw new NotFoundError("Message not found");
    await requireChannelAccess(userId, message.channelId);
    return message;
  }
  throw new NotFoundError("Unsupported synchronized entity");
}

export async function compactSyncEvents(): Promise<number> {
  const result = await prisma.syncEvent.deleteMany({
    where: { createdAt: { lt: new Date(Date.now() - RETENTION_MS) }, publishedAt: { not: null } },
  });
  return result.count;
}
