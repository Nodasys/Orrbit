import type { UnreadSummaryDTO } from "@orrbit/shared";
import { prisma } from "../../lib/prisma.js";
import { emitUnreadStateUpdated } from "../../websocket/emitter.js";
import { requireActiveDmMember } from "./dm-access.js";
import { emitDmReadStateUpdated } from "./dm-emitter.js";
import { shouldSendReadReceipts } from "./privacy.resolver.js";

export async function bumpDmUnread(
  conversationId: string,
  senderId: string,
  messageId: string,
): Promise<void> {
  const members = await prisma.dmMember.findMany({
    where: {
      conversationId,
      leftAt: null,
      userId: { not: senderId },
      acceptedAt: { not: null },
    },
  });

  for (const member of members) {
    const muted =
      member.notificationMode === "muted" &&
      member.mutedUntil &&
      member.mutedUntil > new Date();
    const countImportant = !(muted && member.muteBadge === false);

    await prisma.dmMember.update({
      where: { id: member.id },
      data: {
        unreadCount: { increment: 1 },
        importantUnreadCount: countImportant ? { increment: 1 } : undefined,
        archivedAt: null, // new activity restores from archive
      },
    });

    const summary = await getDmUnreadSummary(member.userId);
    emitUnreadStateUpdated(member.userId, summary);
  }

  void messageId;
}

export async function markDmDelivered(
  messageId: string,
  conversationId: string,
  senderId: string,
): Promise<void> {
  const recipients = await prisma.dmMember.findMany({
    where: {
      conversationId,
      leftAt: null,
      userId: { not: senderId },
    },
    select: { userId: true },
  });

  const now = new Date();
  for (const recipient of recipients) {
    await prisma.dmDelivery.upsert({
      where: { messageId_userId: { messageId, userId: recipient.userId } },
      create: { messageId, userId: recipient.userId, deliveredAt: now },
      update: { deliveredAt: now },
    });
  }
}

export async function markDmRead(
  userId: string,
  conversationId: string,
  lastReadMessageId: string,
): Promise<void> {
  const member = await requireActiveDmMember(userId, conversationId);
  if (!member.acceptedAt) return;

  const message = await prisma.dmMessage.findFirst({
    where: { id: lastReadMessageId, conversationId },
    select: { id: true, senderId: true },
  });
  if (!message) return;

  await prisma.dmMember.update({
    where: { id: member.id },
    data: {
      lastReadMessageId,
      lastReadAt: new Date(),
      unreadCount: 0,
      importantUnreadCount: 0,
    },
  });

  const sendReceipts = await shouldSendReadReceipts(userId);
  if (sendReceipts && message.senderId !== userId) {
    await prisma.dmDelivery.upsert({
      where: { messageId_userId: { messageId: lastReadMessageId, userId } },
      create: {
        messageId: lastReadMessageId,
        userId,
        deliveredAt: new Date(),
        readAt: new Date(),
      },
      update: { readAt: new Date(), deliveredAt: new Date() },
    });
  }

  emitDmReadStateUpdated(conversationId, {
    userId,
    lastReadMessageId,
    unreadCount: 0,
    importantUnreadCount: 0,
  });

  const summary = await getDmUnreadSummary(userId);
  emitUnreadStateUpdated(userId, summary);
}

export async function getDmUnreadSummary(userId: string): Promise<UnreadSummaryDTO> {
  // Merge with channel unread via unread.service when called from there.
  const members = await prisma.dmMember.findMany({
    where: {
      userId,
      leftAt: null,
      acceptedAt: { not: null },
      OR: [{ unreadCount: { gt: 0 } }, { importantUnreadCount: { gt: 0 } }],
    },
    select: {
      conversationId: true,
      unreadCount: true,
      importantUnreadCount: true,
    },
  });

  const dmConversations: UnreadSummaryDTO["dmConversations"] = {};
  let important = 0;
  for (const member of members) {
    dmConversations[member.conversationId] = {
      hasUnread: member.unreadCount > 0,
      importantCount: member.importantUnreadCount,
    };
    important += member.importantUnreadCount;
  }

  return {
    global: { hasUnread: important > 0, importantCount: important },
    workspaces: {},
    channels: {},
    conversations: {},
    dmConversations,
    importantUnreadCount: important,
    notificationUnreadCount: 0,
  };
}

export async function mergeDmIntoUnreadSummary(
  userId: string,
  base: UnreadSummaryDTO,
): Promise<UnreadSummaryDTO> {
  const dm = await getDmUnreadSummary(userId);
  const importantUnreadCount = base.importantUnreadCount + dm.importantUnreadCount;
  return {
    ...base,
    dmConversations: dm.dmConversations,
    importantUnreadCount,
    global: {
      hasUnread: base.global.hasUnread || dm.global.hasUnread,
      importantCount: importantUnreadCount,
    },
  };
}
