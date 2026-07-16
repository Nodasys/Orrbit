import type { DmDraftDTO } from "@orrbit/shared";
import { prisma } from "../../lib/prisma.js";
import { requireActiveDmMember } from "./dm-access.js";

export async function upsertDraft(
  userId: string,
  conversationId: string,
  content: string,
  replyToMessageId?: string | null,
): Promise<DmDraftDTO> {
  await requireActiveDmMember(userId, conversationId);

  if (!content.trim()) {
    await prisma.dmDraft.deleteMany({
      where: { userId, conversationId },
    });
    return {
      conversationId,
      content: "",
      replyToMessageId: null,
      updatedAt: new Date().toISOString(),
    };
  }

  const row = await prisma.dmDraft.upsert({
    where: { userId_conversationId: { userId, conversationId } },
    create: {
      userId,
      conversationId,
      content,
      replyToMessageId: replyToMessageId ?? null,
    },
    update: {
      content,
      replyToMessageId: replyToMessageId ?? null,
    },
  });

  return {
    conversationId: row.conversationId,
    content: row.content,
    replyToMessageId: row.replyToMessageId,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function getDraft(
  userId: string,
  conversationId: string,
): Promise<DmDraftDTO | null> {
  await requireActiveDmMember(userId, conversationId);
  const row = await prisma.dmDraft.findUnique({
    where: { userId_conversationId: { userId, conversationId } },
  });
  if (!row) return null;
  return {
    conversationId: row.conversationId,
    content: row.content,
    replyToMessageId: row.replyToMessageId,
    updatedAt: row.updatedAt.toISOString(),
  };
}
