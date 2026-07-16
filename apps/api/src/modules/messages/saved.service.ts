import type { ChannelSavedMessageDTO } from "@orrbit/shared";
import { redactSpoilers } from "@orrbit/shared";
import { prisma } from "../../lib/prisma.js";
import { NotFoundError } from "../../lib/errors.js";
import { requireChannelAccess } from "../../lib/permissions.js";
import { decryptMessageContent } from "../../lib/message-crypto.js";
import { emitMessageSaveUpdated } from "../../websocket/emitter.js";

function previewOf(message: {
  deletedAt: Date | null;
  type: string;
  encryptedContent: string;
  contentIv: string;
  contentAuthTag: string;
  encryptionKeyVersion: number;
}): string {
  if (message.deletedAt) return "Message deleted";
  if (message.type === "system") return "System update";
  try {
    return redactSpoilers(decryptMessageContent(message)).slice(0, 120);
  } catch {
    return "";
  }
}

export async function saveMessage(
  userId: string,
  messageId: string,
  note?: string,
): Promise<ChannelSavedMessageDTO> {
  const message = await prisma.message.findFirst({
    where: { id: messageId, deletedAt: null },
  });
  if (!message) throw new NotFoundError("Message not found");
  await requireChannelAccess(userId, message.channelId);

  const row = await prisma.channelSavedMessage.upsert({
    where: { userId_messageId: { userId, messageId } },
    create: { userId, messageId, note: note ?? null },
    update: { note: note ?? null },
  });

  emitMessageSaveUpdated(userId, { messageId, saved: true });

  return {
    id: row.id,
    messageId: row.messageId,
    channelId: message.channelId,
    note: row.note,
    preview: previewOf(message),
    unavailable: false,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function unsaveMessage(userId: string, messageId: string): Promise<void> {
  const message = await prisma.message.findFirst({
    where: { id: messageId },
    select: { id: true, channelId: true },
  });
  if (!message) throw new NotFoundError("Message not found");
  await requireChannelAccess(userId, message.channelId);
  await prisma.channelSavedMessage.deleteMany({ where: { userId, messageId } });
  emitMessageSaveUpdated(userId, { messageId, saved: false });
}

export async function listSavedMessages(userId: string): Promise<ChannelSavedMessageDTO[]> {
  const rows = await prisma.channelSavedMessage.findMany({
    where: { userId },
    include: { message: true },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  return rows.map((row) => ({
    id: row.id,
    messageId: row.messageId,
    channelId: row.message.channelId,
    note: row.note,
    preview: previewOf(row.message),
    unavailable: Boolean(row.message.deletedAt),
    createdAt: row.createdAt.toISOString(),
  }));
}
