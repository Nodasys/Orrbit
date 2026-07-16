import type { DmSavedMessageDTO } from "@orrbit/shared";
import { prisma } from "../../lib/prisma.js";
import { requireDmMessageAccess } from "./dm-access.js";
import { previewFromEncrypted } from "./dm-mapper.js";
import { emitDmSaveUpdated } from "./dm-emitter.js";

export async function saveMessage(
  userId: string,
  messageId: string,
  note?: string,
): Promise<DmSavedMessageDTO> {
  const { message } = await requireDmMessageAccess(userId, messageId);
  const row = await prisma.dmSavedMessage.upsert({
    where: { userId_messageId: { userId, messageId } },
    create: { userId, messageId, note: note ?? null },
    update: { note: note ?? null },
  });
  emitDmSaveUpdated(userId, { messageId, saved: true });
  return {
    id: row.id,
    messageId: row.messageId,
    conversationId: message.conversationId,
    note: row.note,
    preview: previewFromEncrypted(message),
    unavailable: false,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function unsaveMessage(userId: string, messageId: string): Promise<void> {
  await requireDmMessageAccess(userId, messageId);
  await prisma.dmSavedMessage.deleteMany({ where: { userId, messageId } });
  emitDmSaveUpdated(userId, { messageId, saved: false });
}

export async function listSavedMessages(userId: string): Promise<DmSavedMessageDTO[]> {
  const rows = await prisma.dmSavedMessage.findMany({
    where: { userId },
    include: { message: true },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  return rows.map((row) => ({
    id: row.id,
    messageId: row.messageId,
    conversationId: row.message.conversationId,
    note: row.note,
    preview: previewFromEncrypted(row.message),
    unavailable: Boolean(row.message.deletedAt || row.message.deletedForEveryone),
    createdAt: row.createdAt.toISOString(),
  }));
}
