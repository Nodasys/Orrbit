import type { AuditEventDTO } from "@orrbit/shared";
import type { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";

export async function recordAuditEvent(input: {
  actorId: string;
  action: string;
  workspaceId?: string;
  targetType?: string;
  targetId?: string;
  metadata?: Prisma.InputJsonObject;
}): Promise<void> {
  await prisma.auditEvent.create({
    data: {
      actorId: input.actorId,
      action: input.action,
      workspaceId: input.workspaceId,
      targetType: input.targetType,
      targetId: input.targetId,
      metadata: input.metadata ?? {},
    },
  });
}

export async function listAuditEvents(input: {
  actorId?: string;
  workspaceId?: string;
  action?: string;
  cursor?: string;
  limit: number;
}): Promise<{ events: AuditEventDTO[]; nextCursor: string | null }> {
  const rows = await prisma.auditEvent.findMany({
    where: {
      actorId: input.actorId,
      workspaceId: input.workspaceId,
      action: input.action ? { contains: input.action, mode: "insensitive" } : undefined,
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    cursor: input.cursor ? { id: input.cursor } : undefined,
    skip: input.cursor ? 1 : 0,
    take: input.limit + 1,
    include: {
      actor: {
        select: { displayName: true, username: true, avatarUrl: true },
      },
    },
  });
  const hasMore = rows.length > input.limit;
  const page = rows.slice(0, input.limit);
  return {
    events: page.map((row) => ({
      id: row.id,
      actorId: row.actorId,
      actorDisplayName:
        row.actor?.displayName ?? row.actor?.username ?? null,
      actorAvatarUrl: row.actor?.avatarUrl ?? null,
      workspaceId: row.workspaceId,
      action: row.action,
      targetType: row.targetType,
      targetId: row.targetId,
      metadata: row.metadata as Record<string, unknown>,
      createdAt: row.createdAt.toISOString(),
    })),
    nextCursor: hasMore ? page.at(-1)?.id ?? null : null,
  };
}
