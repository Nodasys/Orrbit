import type { ChannelDraftDTO, ChannelDraftInput } from "@orrbit/shared";
import { prisma } from "../../lib/prisma.js";
import { requireChannelAccess } from "../../lib/permissions.js";

export async function getChannelDraft(
  userId: string,
  channelId: string,
  draftKey = "main",
): Promise<ChannelDraftDTO | null> {
  await requireChannelAccess(userId, channelId);
  const row = await prisma.channelDraft.findUnique({
    where: {
      userId_channelId_draftKey: { userId, channelId, draftKey },
    },
  });
  if (!row) return null;
  return {
    channelId: row.channelId,
    draftKey: row.draftKey,
    content: row.content,
    replyToMessageId: row.replyToMessageId,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function upsertChannelDraft(
  userId: string,
  channelId: string,
  input: ChannelDraftInput,
): Promise<ChannelDraftDTO> {
  await requireChannelAccess(userId, channelId);
  const draftKey = input.draftKey ?? "main";
  const content = input.content ?? "";
  const replyToMessageId = input.replyToMessageId ?? null;

  if (!content.trim() && !replyToMessageId) {
    await prisma.channelDraft.deleteMany({
      where: { userId, channelId, draftKey },
    });
    return {
      channelId,
      draftKey,
      content: "",
      replyToMessageId: null,
      updatedAt: new Date().toISOString(),
    };
  }

  const row = await prisma.channelDraft.upsert({
    where: {
      userId_channelId_draftKey: { userId, channelId, draftKey },
    },
    create: {
      userId,
      channelId,
      draftKey,
      content,
      replyToMessageId,
    },
    update: {
      content,
      replyToMessageId,
    },
  });

  return {
    channelId: row.channelId,
    draftKey: row.draftKey,
    content: row.content,
    replyToMessageId: row.replyToMessageId,
    updatedAt: row.updatedAt.toISOString(),
  };
}
