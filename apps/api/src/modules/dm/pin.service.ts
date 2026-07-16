import type { DmPinnedMessageDTO } from "@orrbit/shared";
import { prisma } from "../../lib/prisma.js";
import { ForbiddenError } from "../../lib/errors.js";
import { requireActiveDmMember, requireDmMessageAccess } from "./dm-access.js";
import { previewFromEncrypted } from "./dm-mapper.js";
import { emitDmPinUpdated } from "./dm-emitter.js";

async function assertCanPin(userId: string, conversationId: string): Promise<void> {
  const member = await requireActiveDmMember(userId, conversationId);
  if (member.conversation.type === "GROUP" && member.role !== "OWNER") {
    throw new ForbiddenError("Only group owners can pin messages");
  }
}

export async function pinMessage(
  userId: string,
  messageId: string,
): Promise<DmPinnedMessageDTO> {
  const { message } = await requireDmMessageAccess(userId, messageId);
  await assertCanPin(userId, message.conversationId);

  const row = await prisma.dmPinnedMessage.upsert({
    where: {
      conversationId_messageId: {
        conversationId: message.conversationId,
        messageId,
      },
    },
    create: {
      conversationId: message.conversationId,
      messageId,
      pinnedById: userId,
    },
    update: {},
  });

  emitDmPinUpdated(message.conversationId, {
    messageId,
    pinned: true,
    pinnedById: userId,
  });

  return {
    id: row.id,
    messageId: row.messageId,
    conversationId: row.conversationId,
    pinnedById: row.pinnedById,
    preview: previewFromEncrypted(message),
    createdAt: row.createdAt.toISOString(),
  };
}

export async function unpinMessage(userId: string, messageId: string): Promise<void> {
  const { message } = await requireDmMessageAccess(userId, messageId);
  await assertCanPin(userId, message.conversationId);
  await prisma.dmPinnedMessage.deleteMany({
    where: { conversationId: message.conversationId, messageId },
  });
  emitDmPinUpdated(message.conversationId, { messageId, pinned: false });
}

export async function listPinnedMessages(
  userId: string,
  conversationId: string,
): Promise<DmPinnedMessageDTO[]> {
  await requireActiveDmMember(userId, conversationId);
  const rows = await prisma.dmPinnedMessage.findMany({
    where: { conversationId },
    include: { message: true },
    orderBy: { createdAt: "desc" },
  });
  return rows.map((row) => ({
    id: row.id,
    messageId: row.messageId,
    conversationId: row.conversationId,
    pinnedById: row.pinnedById,
    preview: previewFromEncrypted(row.message),
    createdAt: row.createdAt.toISOString(),
  }));
}
