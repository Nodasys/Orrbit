import type { ChannelPinnedMessageDTO } from "@orrbit/shared";
import { redactSpoilers } from "@orrbit/shared";
import { NotFoundError } from "../../lib/errors.js";
import { decryptMessageContent } from "../../lib/message-crypto.js";
import { requireChannelAccess } from "../../lib/permissions.js";
import { prisma } from "../../lib/prisma.js";
import { emitMessagePinUpdated } from "../../websocket/emitter.js";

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

export async function pinMessage(
  userId: string,
  messageId: string,
): Promise<ChannelPinnedMessageDTO> {
  const message = await prisma.message.findFirst({
    where: { id: messageId, deletedAt: null },
  });
  if (!message) throw new NotFoundError("Message not found");
  await requireChannelAccess(userId, message.channelId);

  const row = await prisma.channelPinnedMessage.upsert({
    where: {
      channelId_messageId: { channelId: message.channelId, messageId },
    },
    create: {
      channelId: message.channelId,
      messageId,
      pinnedById: userId,
    },
    update: {},
  });

  emitMessagePinUpdated(message.channelId, {
    messageId,
    pinned: true,
    pinnedById: userId,
  });

  return {
    id: row.id,
    messageId: row.messageId,
    channelId: row.channelId,
    pinnedById: row.pinnedById,
    preview: previewOf(message),
    createdAt: row.createdAt.toISOString(),
  };
}

export async function unpinMessage(userId: string, messageId: string): Promise<void> {
  const message = await prisma.message.findFirst({
    where: { id: messageId },
    select: { id: true, channelId: true },
  });
  if (!message) throw new NotFoundError("Message not found");
  await requireChannelAccess(userId, message.channelId);
  await prisma.channelPinnedMessage.deleteMany({
    where: { channelId: message.channelId, messageId },
  });
  emitMessagePinUpdated(message.channelId, { messageId, pinned: false });
}

export async function listPinnedMessages(
  userId: string,
  channelId: string,
): Promise<ChannelPinnedMessageDTO[]> {
  await requireChannelAccess(userId, channelId);
  const rows = await prisma.channelPinnedMessage.findMany({
    where: { channelId },
    include: { message: true },
    orderBy: { createdAt: "desc" },
  });
  return rows.map((row) => ({
    id: row.id,
    messageId: row.messageId,
    channelId: row.channelId,
    pinnedById: row.pinnedById,
    preview: previewOf(row.message),
    createdAt: row.createdAt.toISOString(),
  }));
}
