import type { UnreadSummaryDTO } from "@orrbit/shared";
import { prisma } from "../../lib/prisma.js";
import { emitUnreadStateUpdated } from "../../websocket/emitter.js";

export async function getUnreadSummary(userId: string): Promise<UnreadSummaryDTO> {
  const [channelStates, conversationStates, dmStates, importantNotifications] = await Promise.all([
    prisma.channelReadState.findMany({
      where: {
        userId,
        OR: [{ unreadCount: { gt: 0 } }, { importantUnreadCount: { gt: 0 } }],
      },
      select: {
        channelId: true,
        unreadCount: true,
        importantUnreadCount: true,
        channel: { select: { workspaceId: true } },
      },
    }),
    prisma.conversationParticipant.findMany({
      where: { userId, unreadCount: { gt: 0 } },
      select: {
        conversationId: true,
        unreadCount: true,
        conversation: { select: { workspaceId: true } },
      },
    }),
    prisma.dmMember.findMany({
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
    }),
    prisma.notification.count({
      where: {
        userId,
        dismissedAt: null,
        readAt: null,
        countsAsImportant: true,
      },
    }),
  ]);

  const channels: UnreadSummaryDTO["channels"] = {};
  const workspaces: UnreadSummaryDTO["workspaces"] = {};
  const conversations: UnreadSummaryDTO["conversations"] = {};
  const dmConversations: UnreadSummaryDTO["dmConversations"] = {};

  let hasUnread = false;

  for (const state of channelStates) {
    const channelHasUnread = state.unreadCount > 0 || state.importantUnreadCount > 0;
    if (!channelHasUnread) continue;
    hasUnread = true;
    channels[state.channelId] = {
      hasUnread: state.unreadCount > 0 || state.importantUnreadCount > 0,
      importantCount: state.importantUnreadCount,
    };
    const workspaceId = state.channel.workspaceId;
    const existing = workspaces[workspaceId] ?? { hasUnread: false, importantCount: 0 };
    workspaces[workspaceId] = {
      hasUnread: true,
      importantCount: existing.importantCount + state.importantUnreadCount,
    };
  }

  for (const state of conversationStates) {
    hasUnread = true;
    conversations[state.conversationId] = {
      hasUnread: true,
      importantCount: state.unreadCount > 0 ? 1 : 0,
    };
    const workspaceId = state.conversation.workspaceId;
    const existing = workspaces[workspaceId] ?? { hasUnread: false, importantCount: 0 };
    workspaces[workspaceId] = {
      hasUnread: true,
      importantCount: existing.importantCount + (state.unreadCount > 0 ? 1 : 0),
    };
  }

  for (const state of dmStates) {
    hasUnread = true;
    dmConversations[state.conversationId] = {
      hasUnread: state.unreadCount > 0,
      importantCount: state.importantUnreadCount,
    };
  }

  // Important badge = unread important notifications (authoritative), not sum of channel counters.
  const importantCount = importantNotifications;

  return {
    global: {
      hasUnread: hasUnread || importantCount > 0,
      importantCount,
    },
    workspaces,
    channels,
    conversations,
    dmConversations,
    importantUnreadCount: importantCount,
    notificationUnreadCount: await prisma.notification.count({
      where: { userId, dismissedAt: null, readAt: null },
    }),
  };
}

export async function bumpChannelUnread(
  userId: string,
  channelId: string,
  options: { important: boolean },
): Promise<void> {
  await prisma.channelReadState.upsert({
    where: { userId_channelId: { userId, channelId } },
    create: {
      userId,
      channelId,
      unreadCount: 1,
      importantUnreadCount: options.important ? 1 : 0,
    },
    update: {
      unreadCount: { increment: 1 },
      ...(options.important
        ? { importantUnreadCount: { increment: 1 } }
        : {}),
    },
  });
}

export async function markChannelRead(
  userId: string,
  channelId: string,
  lastReadMessageId?: string,
): Promise<UnreadSummaryDTO> {
  await prisma.channelReadState.upsert({
    where: { userId_channelId: { userId, channelId } },
    create: {
      userId,
      channelId,
      unreadCount: 0,
      importantUnreadCount: 0,
      lastReadMessageId: lastReadMessageId ?? null,
      lastReadAt: new Date(),
    },
    update: {
      unreadCount: 0,
      importantUnreadCount: 0,
      lastReadMessageId: lastReadMessageId ?? undefined,
      lastReadAt: new Date(),
    },
  });

  await prisma.notification.updateMany({
    where: {
      userId,
      channelId,
      readAt: null,
      dismissedAt: null,
    },
    data: { readAt: new Date() },
  });

  await prisma.messageMention.updateMany({
    where: { mentionedUserId: userId, channelId, readAt: null },
    data: { readAt: new Date() },
  });

  const summary = await getUnreadSummary(userId);
  emitUnreadStateUpdated(userId, summary);
  return summary;
}

export async function markWorkspaceRead(
  userId: string,
  workspaceId: string,
): Promise<UnreadSummaryDTO> {
  const channels = await prisma.channel.findMany({
    where: { workspaceId, deletedAt: null },
    select: { id: true },
  });
  const channelIds = channels.map((channel) => channel.id);
  if (channelIds.length > 0) {
    await prisma.channelReadState.updateMany({
      where: { userId, channelId: { in: channelIds } },
      data: {
        unreadCount: 0,
        importantUnreadCount: 0,
        lastReadAt: new Date(),
      },
    });
    await prisma.notification.updateMany({
      where: {
        userId,
        workspaceId,
        readAt: null,
        dismissedAt: null,
      },
      data: { readAt: new Date() },
    });
  }

  await prisma.conversationParticipant.updateMany({
    where: {
      userId,
      conversation: { workspaceId },
      unreadCount: { gt: 0 },
    },
    data: { unreadCount: 0, lastReadAt: new Date() },
  });

  const summary = await getUnreadSummary(userId);
  emitUnreadStateUpdated(userId, summary);
  return summary;
}

export async function markEverythingRead(userId: string): Promise<UnreadSummaryDTO> {
  await prisma.$transaction([
    prisma.channelReadState.updateMany({
      where: { userId },
      data: {
        unreadCount: 0,
        importantUnreadCount: 0,
        lastReadAt: new Date(),
      },
    }),
    prisma.conversationParticipant.updateMany({
      where: { userId, unreadCount: { gt: 0 } },
      data: { unreadCount: 0, lastReadAt: new Date() },
    }),
    prisma.dmMember.updateMany({
      where: { userId },
      data: {
        unreadCount: 0,
        importantUnreadCount: 0,
        lastReadAt: new Date(),
      },
    }),
    prisma.notification.updateMany({
      where: { userId, readAt: null, dismissedAt: null },
      data: { readAt: new Date() },
    }),
    prisma.messageMention.updateMany({
      where: { mentionedUserId: userId, readAt: null },
      data: { readAt: new Date() },
    }),
  ]);

  const summary = await getUnreadSummary(userId);
  emitUnreadStateUpdated(userId, summary);
  return summary;
}

export async function publishUnreadSummary(userId: string): Promise<void> {
  const summary = await getUnreadSummary(userId);
  emitUnreadStateUpdated(userId, summary);
}
