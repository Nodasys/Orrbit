import type { UpdateSessionInput, UserSessionDTO } from "@orrbit/shared";
import { NotFoundError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { recordAuditEvent } from "./audit.service.js";

function toDTO(session: {
  id: string;
  name: string;
  userAgent: string | null;
  platform: string | null;
  ipAddress: string | null;
  trusted: boolean;
  lastActiveAt: Date;
  revokedAt: Date | null;
  createdAt: Date;
}): UserSessionDTO {
  return {
    ...session,
    lastActiveAt: session.lastActiveAt.toISOString(),
    revokedAt: session.revokedAt?.toISOString() ?? null,
    createdAt: session.createdAt.toISOString(),
  };
}

export async function listSessions(
  userId: string,
  currentSessionId?: string,
): Promise<UserSessionDTO[]> {
  const sessions = await prisma.userSession.findMany({
    where: { userId, revokedAt: null },
    orderBy: { lastActiveAt: "desc" },
  });
  return sessions.map((session) => ({
    ...toDTO(session),
    isCurrent: currentSessionId ? session.id === currentSessionId : false,
  }));
}

async function requireSession(userId: string, sessionId: string) {
  const session = await prisma.userSession.findFirst({
    where: { id: sessionId, userId },
  });
  if (!session) throw new NotFoundError("Session not found");
  return session;
}

export async function updateSession(
  userId: string,
  sessionId: string,
  input: UpdateSessionInput,
): Promise<UserSessionDTO> {
  await requireSession(userId, sessionId);
  const session = await prisma.userSession.update({
    where: { id: sessionId },
    data: input,
  });
  await recordAuditEvent({
    actorId: userId,
    action: "security.session_updated",
    targetType: "session",
    targetId: sessionId,
    metadata: { fields: Object.keys(input) },
  });
  return toDTO(session);
}

export async function revokeSession(userId: string, sessionId: string): Promise<void> {
  const session = await requireSession(userId, sessionId);
  if (session.revokedAt) return;
  const now = new Date();
  await prisma.$transaction([
    prisma.userSession.update({
      where: { id: sessionId },
      data: { revokedAt: now },
    }),
    prisma.refreshToken.updateMany({
      where: { userId, sessionId, revokedAt: null },
      data: { revokedAt: now },
    }),
  ]);
  await recordAuditEvent({
    actorId: userId,
    action: "security.session_revoked",
    targetType: "session",
    targetId: sessionId,
  });
  const { disconnectSessionSockets } = await import("../../websocket/emitter.js");
  await disconnectSessionSockets(sessionId, "session_revoked");
}

export async function revokeOtherSessions(userId: string, keepSessionId?: string): Promise<number> {
  const now = new Date();
  const where = {
    userId,
    revokedAt: null,
    ...(keepSessionId ? { id: { not: keepSessionId } } : {}),
  };
  const sessions = await prisma.userSession.findMany({
    where,
    select: { id: true },
  });
  if (sessions.length === 0) return 0;
  const ids = sessions.map(({ id }) => id);
  await prisma.$transaction([
    prisma.userSession.updateMany({
      where: { id: { in: ids } },
      data: { revokedAt: now },
    }),
    prisma.refreshToken.updateMany({
      where: { userId, sessionId: { in: ids }, revokedAt: null },
      data: { revokedAt: now },
    }),
  ]);
  await recordAuditEvent({
    actorId: userId,
    action: "security.other_sessions_revoked",
    targetType: "session",
    metadata: { count: ids.length },
  });
  const { disconnectSessionSockets } = await import("../../websocket/emitter.js");
  await Promise.all(ids.map((id) => disconnectSessionSockets(id, "session_revoked")));
  return ids.length;
}
