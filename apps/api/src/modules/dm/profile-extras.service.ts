import { prisma } from "../../lib/prisma.js";
import { requireActiveDmMember } from "./dm-access.js";
import { NotFoundError } from "../../lib/errors.js";

export async function setNickname(
  ownerId: string,
  targetId: string,
  nickname: string,
): Promise<{ targetId: string; nickname: string }> {
  const row = await prisma.userNickname.upsert({
    where: { ownerId_targetId: { ownerId, targetId } },
    create: { ownerId, targetId, nickname },
    update: { nickname },
  });
  return { targetId: row.targetId, nickname: row.nickname };
}

export async function clearNickname(ownerId: string, targetId: string): Promise<void> {
  await prisma.userNickname.deleteMany({ where: { ownerId, targetId } });
}

export async function setPrivateNote(
  ownerId: string,
  targetId: string,
  note: string,
): Promise<{ targetId: string; note: string }> {
  const row = await prisma.userPrivateNote.upsert({
    where: { ownerId_targetId: { ownerId, targetId } },
    create: { ownerId, targetId, note },
    update: { note },
  });
  return { targetId: row.targetId, note: row.note };
}

export async function getPrivateNote(
  ownerId: string,
  targetId: string,
): Promise<string | null> {
  const row = await prisma.userPrivateNote.findUnique({
    where: { ownerId_targetId: { ownerId, targetId } },
  });
  return row?.note ?? null;
}

export async function createReport(
  reporterId: string,
  input: {
    reason: "spam" | "harassment" | "impersonation" | "scam" | "illegal" | "other";
    destination: "local_instance";
    comment?: string;
    messageId?: string;
    targetUserId?: string;
    conversationId?: string;
    contextMessageIds?: string[];
  },
) {
  if (input.conversationId) {
    await requireActiveDmMember(reporterId, input.conversationId);
  }
  if (input.messageId) {
    const message = await prisma.dmMessage.findUnique({
      where: { id: input.messageId },
      select: { conversationId: true },
    });
    if (!message) throw new NotFoundError("Message not found");
    await requireActiveDmMember(reporterId, message.conversationId);
  }

  // Never auto-forward to an external Orrbit platform.
  const row = await prisma.dmReport.create({
    data: {
      reporterId,
      targetUserId: input.targetUserId ?? null,
      conversationId: input.conversationId ?? null,
      messageId: input.messageId ?? null,
      reason: input.reason,
      destination: "local_instance",
      comment: input.comment ?? null,
      contextMessageIds: input.contextMessageIds ?? [],
    },
  });
  return { id: row.id, destination: row.destination, createdAt: row.createdAt.toISOString() };
}
