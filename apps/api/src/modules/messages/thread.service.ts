import type { MessageAuthorDTO } from "@orrbit/shared";
import { prisma } from "../../lib/prisma.js";

export async function getThreadParticipants(
  threadRootMessageId: string,
  limit = 3,
): Promise<MessageAuthorDTO[]> {
  const rows = await prisma.message.findMany({
    where: { parentId: threadRootMessageId, deletedAt: null },
    orderBy: { createdAt: "desc" },
    distinct: ["authorId"],
    take: limit,
    select: {
      author: { select: { id: true, displayName: true, avatarUrl: true } },
    },
  });
  return rows.map((row) => ({
    id: row.author.id,
    displayName: row.author.displayName ?? row.author.id,
    avatarUrl: row.author.avatarUrl,
  }));
}

export async function upsertThreadParticipant(
  userId: string,
  threadRootMessageId: string,
): Promise<void> {
  await prisma.threadParticipant.upsert({
    where: { userId_threadRootMessageId: { userId, threadRootMessageId } },
    create: { userId, threadRootMessageId },
    update: { updatedAt: new Date() },
  });
}

export async function markThreadRead(
  userId: string,
  threadRootMessageId: string,
): Promise<void> {
  await prisma.threadParticipant.upsert({
    where: { userId_threadRootMessageId: { userId, threadRootMessageId } },
    create: { userId, threadRootMessageId, lastReadAt: new Date() },
    update: { lastReadAt: new Date() },
  });
}

export async function getThreadUnreadCount(
  userId: string,
  threadRootMessageId: string,
  lastReplyAt: Date | null,
): Promise<number> {
  if (!lastReplyAt) return 0;
  const participant = await prisma.threadParticipant.findUnique({
    where: { userId_threadRootMessageId: { userId, threadRootMessageId } },
    select: { lastReadAt: true },
  });
  if (!participant?.lastReadAt) {
    return prisma.message.count({
      where: {
        parentId: threadRootMessageId,
        deletedAt: null,
        authorId: { not: userId },
      },
    });
  }
  return prisma.message.count({
    where: {
      parentId: threadRootMessageId,
      deletedAt: null,
      authorId: { not: userId },
      createdAt: { gt: participant.lastReadAt },
    },
  });
}
