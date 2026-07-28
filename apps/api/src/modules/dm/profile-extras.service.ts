import { prisma } from "../../lib/prisma.js";
import { requireActiveDmMember } from "./dm-access.js";
import { NotFoundError } from "../../lib/errors.js";
import { BadRequestError } from "../../lib/errors.js";
import { requireChannelAccess } from "../../lib/permissions.js";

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
    channelMessageId?: string;
    targetUserId?: string;
    conversationId?: string;
    contextMessageIds?: string[];
  },
) {
  if (input.messageId && input.channelMessageId) {
    throw new BadRequestError("Report one message at a time");
  }
  let conversationId = input.conversationId ?? null;
  let workspaceId: string | null = null;
  let targetUserId = input.targetUserId ?? null;

  if (input.conversationId) {
    await requireActiveDmMember(reporterId, input.conversationId);
  }
  if (input.messageId) {
    const message = await prisma.dmMessage.findUnique({
      where: { id: input.messageId },
      select: { conversationId: true, senderId: true },
    });
    if (!message) throw new NotFoundError("Message not found");
    await requireActiveDmMember(reporterId, message.conversationId);
    conversationId = message.conversationId;
    if (targetUserId && targetUserId !== message.senderId) {
      throw new BadRequestError("Reported user does not match the message author");
    }
    targetUserId = message.senderId;
  }
  if (input.channelMessageId) {
    const message = await prisma.message.findFirst({
      where: { id: input.channelMessageId, deletedAt: null },
      select: { channelId: true, authorId: true },
    });
    if (!message) throw new NotFoundError("Message not found");
    workspaceId = (await requireChannelAccess(reporterId, message.channelId)).workspaceId;
    if (targetUserId && targetUserId !== message.authorId) {
      throw new BadRequestError("Reported user does not match the message author");
    }
    targetUserId = message.authorId;
  }
  if (targetUserId && !input.messageId && !input.channelMessageId) {
    const sharedConversation = await prisma.dmConversation.findFirst({
      where: {
        members: {
          every: {
            OR: [{ userId: reporterId }, { userId: targetUserId }],
          },
        },
        AND: [
          { members: { some: { userId: reporterId, leftAt: null } } },
          { members: { some: { userId: targetUserId, leftAt: null } } },
        ],
      },
      select: { id: true },
    });
    if (!sharedConversation) throw new NotFoundError("Report context not found");
    conversationId = sharedConversation.id;
  }
  if (input.contextMessageIds?.length) {
    if (!conversationId) throw new BadRequestError("Context messages require a DM report");
    const contextCount = await prisma.dmMessage.count({
      where: { id: { in: input.contextMessageIds }, conversationId },
    });
    if (contextCount !== new Set(input.contextMessageIds).size) {
      throw new BadRequestError("Invalid report context");
    }
  }

  // Never auto-forward to an external Orrbit platform.
  const row = await prisma.dmReport.create({
    data: {
      reporterId,
      targetUserId,
      conversationId,
      messageId: input.messageId ?? null,
      channelMessageId: input.channelMessageId ?? null,
      workspaceId,
      reason: input.reason,
      destination: "local_instance",
      comment: input.comment ?? null,
      contextMessageIds: input.contextMessageIds ?? [],
    },
  });
  return { id: row.id, destination: row.destination, createdAt: row.createdAt.toISOString() };
}
