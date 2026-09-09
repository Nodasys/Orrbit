import {
  listNotificationsQuerySchema,
  NOTIFICATION_TYPE_REGISTRY,
  type NotificationDTO,
  type NotificationPreferencesInput,
  type NotificationType,
  notificationPreferencesSchema,
  pickHighestPriorityType,
  type UnreadSummaryDTO,
} from "@orrbit/shared";
import type { Prisma } from "@prisma/client";
import { NotFoundError } from "../../lib/errors.js";
import { requireChannelAccess, requireWorkspaceMembership } from "../../lib/permissions.js";
import { prisma } from "../../lib/prisma.js";
import {
  emitNotificationCreated,
  emitNotificationDismissed,
  emitNotificationRead,
} from "../../websocket/emitter.js";
import { getNotificationPreferences } from "../settings/preferences.service.js";
import { appendSyncEvent, dispatchSyncEvent } from "../sync/sync.service.js";
import { mapPriority, previewFromContent, toNotificationDTO } from "./notification.mapper.js";
import { cleanupExpiredNotifications, notificationTypesForTab } from "./notification-retention.js";
import { type MuteState, resolveNotificationPolicy } from "./policy.resolver.js";
import { bumpChannelUnread, getUnreadSummary, publishUnreadSummary } from "./unread.service.js";

export interface CreateNotificationInput {
  userId: string;
  type: NotificationType;
  workspaceId?: string | null;
  channelId?: string | null;
  conversationId?: string | null;
  messageId?: string | null;
  actorUserId?: string | null;
  preview?: string | null;
  conversationSecurityMode?: "SERVER_ENCRYPTED" | "END_TO_END_ENCRYPTED" | null;
  metadata?: Record<string, unknown>;
  deduplicationKey: string;
  recipientViewingTarget?: boolean;
}

async function loadMuteState(
  userId: string,
  workspaceId?: string | null,
  channelId?: string | null,
): Promise<MuteState> {
  const now = new Date();
  const mutes = await prisma.notificationMute.findMany({
    where: {
      userId,
      OR: [
        ...(workspaceId ? [{ targetType: "workspace" as const, targetId: workspaceId }] : []),
        ...(channelId ? [{ targetType: "channel" as const, targetId: channelId }] : []),
      ],
    },
  });

  const active = (targetType: "workspace" | "channel", targetId?: string | null) => {
    if (!targetId) return false;
    const mute = mutes.find((item) => item.targetType === targetType && item.targetId === targetId);
    if (!mute) return false;
    if (mute.mutedUntil && mute.mutedUntil <= now) return false;
    return true;
  };

  return {
    workspaceMuted: active("workspace", workspaceId),
    channelMuted: active("channel", channelId),
  };
}

export async function createNotification(
  input: CreateNotificationInput,
): Promise<NotificationDTO | null> {
  const def = NOTIFICATION_TYPE_REGISTRY[input.type];
  if (!def?.implemented && input.type !== "CHANNEL_MESSAGE") return null;

  const [preferences, mute, user] = await Promise.all([
    getNotificationPreferences(input.userId),
    loadMuteState(input.userId, input.workspaceId, input.channelId),
    prisma.user.findUnique({
      where: { id: input.userId },
      select: { presenceStatus: true },
    }),
  ]);

  const decision = resolveNotificationPolicy({
    type: input.type,
    preferences,
    mute,
    presenceStatus: user?.presenceStatus ?? "online",
    workspaceId: input.workspaceId,
    channelId: input.channelId,
    recipientViewingTarget: input.recipientViewingTarget,
  });

  if (input.channelId && decision.incrementUnread) {
    await bumpChannelUnread(input.userId, input.channelId, {
      important: decision.incrementImportantBadge,
    });
  }

  if (!decision.createPersistent) {
    if (decision.incrementUnread) {
      await publishUnreadSummary(input.userId);
    }
    return null;
  }

  const existing = await prisma.notification.findUnique({
    where: {
      userId_deduplicationKey: {
        userId: input.userId,
        deduplicationKey: input.deduplicationKey,
      },
    },
  });
  if (existing) {
    await publishUnreadSummary(input.userId);
    return toNotificationDTO(existing);
  }

  const titleKey = `notification.type.${input.type}`;
  const row = await prisma.notification.create({
    data: {
      userId: input.userId,
      type: input.type,
      priority: mapPriority(input.type),
      workspaceId: input.workspaceId ?? null,
      channelId: input.channelId ?? null,
      conversationId: input.conversationId ?? null,
      messageId: input.messageId ?? null,
      actorUserId: input.actorUserId ?? null,
      titleKey,
      preview:
        input.conversationSecurityMode === "END_TO_END_ENCRYPTED"
          ? null
          : input.preview
            ? previewFromContent(input.preview)
            : null,
      conversationSecurityMode: input.conversationSecurityMode ?? null,
      metadata: {
        ...(input.metadata ?? {}),
        showDesktop: decision.showDesktop,
        playSound: decision.playSound,
        policyReason: decision.reason,
      } as Prisma.InputJsonObject,
      deduplicationKey: input.deduplicationKey,
      countsAsImportant: decision.incrementImportantBadge,
    },
  });

  const dto = toNotificationDTO(row);
  emitNotificationCreated(input.userId, {
    ...dto,
    desktop: decision.showDesktop,
    sound: decision.playSound,
  });
  await publishUnreadSummary(input.userId);
  return dto;
}

export async function notifyConversationRecipients(params: {
  authorId: string;
  workspaceId: string;
  conversationId: string;
  messageId: string;
  content: string;
  mentionedUserIds: string[];
}): Promise<void> {
  const participants = await prisma.conversationParticipant.findMany({
    where: { conversationId: params.conversationId, userId: { not: params.authorId } },
    select: { userId: true },
  });

  const mentioned = new Set(params.mentionedUserIds);
  for (const participant of participants) {
    const type: NotificationType = mentioned.has(participant.userId)
      ? "CONVERSATION_MENTION"
      : "FOLLOWED_CONVERSATION_REPLY";
    await createNotification({
      userId: participant.userId,
      type,
      workspaceId: params.workspaceId,
      conversationId: params.conversationId,
      messageId: params.messageId,
      actorUserId: params.authorId,
      preview: params.content,
      deduplicationKey: `conv-msg:${params.messageId}:${participant.userId}`,
      metadata: { conversationId: params.conversationId },
    });
  }
}

export async function notifyMessageRecipients(params: {
  authorId: string;
  workspaceId: string;
  channelId: string;
  messageId: string;
  content: string;
  mentionedUserIds: string[];
  replyToAuthorId?: string | null;
  parentId?: string | null;
  /** Optional client-reported viewers at latest — map userId -> true */
  viewersAtLatest?: Set<string>;
}): Promise<void> {
  const recipientReasons = new Map<string, NotificationType[]>();

  const add = (userId: string, type: NotificationType) => {
    if (userId === params.authorId) return;
    const existing = recipientReasons.get(userId) ?? [];
    existing.push(type);
    recipientReasons.set(userId, existing);
  };

  for (const mentionedUserId of params.mentionedUserIds) {
    add(mentionedUserId, "PERSONAL_MENTION");
  }

  if (params.replyToAuthorId) {
    add(params.replyToAuthorId, "MESSAGE_REPLY");
  }

  if (params.parentId) {
    const followers = await prisma.threadParticipant.findMany({
      where: {
        threadRootMessageId: params.parentId,
        following: true,
        userId: { not: params.authorId },
      },
      select: { userId: true },
    });
    for (const follower of followers) {
      add(follower.userId, "THREAD_REPLY");
    }
  }

  // Ordinary channel unread for other members who are not getting a persistent notify type
  // beyond CHANNEL_MESSAGE (unread bump only).
  const members = await prisma.channelMember.findMany({
    where: { channelId: params.channelId, userId: { not: params.authorId } },
    select: { userId: true },
  });
  for (const member of members) {
    if (!recipientReasons.has(member.userId)) {
      recipientReasons.set(member.userId, ["CHANNEL_MESSAGE"]);
    }
  }

  for (const [userId, reasons] of recipientReasons) {
    const type = pickHighestPriorityType(reasons);
    if (!type) continue;
    const viewing = params.viewersAtLatest?.has(userId) ?? false;
    await createNotification({
      userId,
      type,
      workspaceId: params.workspaceId,
      channelId: params.channelId,
      messageId: params.messageId,
      actorUserId: params.authorId,
      preview: params.content,
      deduplicationKey: `msg:${params.messageId}:${userId}`,
      recipientViewingTarget: viewing,
      metadata: { reasons },
    });
  }
}

export async function listNotifications(
  userId: string,
  rawQuery: unknown,
): Promise<{ notifications: NotificationDTO[]; nextCursor: string | null }> {
  // Opportunistic bounded cleanup — indexed timestamps, never full-table scan.
  void cleanupExpiredNotifications(25).catch(() => undefined);

  const query = listNotificationsQuerySchema.parse(rawQuery);
  const where: Prisma.NotificationWhereInput = {
    userId,
    dismissedAt: null,
  };

  if (query.unreadOnly) where.readAt = null;

  const typeFilter = notificationTypesForTab(query.tab);
  if (typeFilter) {
    where.type = { in: typeFilter };
  } else if (query.tab === "conversations") {
    where.OR = [
      { conversationId: { not: null } },
      { type: { in: ["FOLLOWED_CONVERSATION_REPLY", "CONVERSATION_MENTION"] } },
    ];
  }

  if (query.cursor) {
    const cursorRow = await prisma.notification.findFirst({
      where: { id: query.cursor, userId },
      select: { createdAt: true },
    });
    if (cursorRow) {
      where.createdAt = { lt: cursorRow.createdAt };
    }
  }

  const rows = await prisma.notification.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: query.limit + 1,
  });

  const page = rows.slice(0, query.limit);
  const nextCursor = rows.length > query.limit ? (page[page.length - 1]?.id ?? null) : null;
  return {
    notifications: page.map(toNotificationDTO),
    nextCursor,
  };
}

export async function markNotificationsRead(
  userId: string,
  input: { notificationIds?: string[]; all?: boolean },
): Promise<UnreadSummaryDTO> {
  if (input.all) {
    await prisma.notification.updateMany({
      where: { userId, readAt: null, dismissedAt: null },
      data: { readAt: new Date() },
    });
  } else if (input.notificationIds?.length) {
    await prisma.notification.updateMany({
      where: {
        userId,
        id: { in: input.notificationIds },
        readAt: null,
      },
      data: { readAt: new Date() },
    });
    emitNotificationRead(userId, input.notificationIds);
  }
  const summary = await getUnreadSummary(userId);
  await publishUnreadSummary(userId);
  return summary;
}

export async function dismissNotification(userId: string, notificationId: string): Promise<void> {
  const existing = await prisma.notification.findFirst({
    where: { id: notificationId, userId },
  });
  if (!existing) throw new NotFoundError("Notification not found");
  await prisma.notification.update({
    where: { id: notificationId },
    data: { dismissedAt: new Date(), readAt: existing.readAt ?? new Date() },
  });
  emitNotificationDismissed(userId, notificationId);
  await publishUnreadSummary(userId);
}

/** Soft-dismiss all read notifications for the user. */
export async function dismissReadNotifications(userId: string): Promise<number> {
  const rows = await prisma.notification.findMany({
    where: { userId, dismissedAt: null, readAt: { not: null } },
    select: { id: true },
    take: 200,
  });
  if (!rows.length) return 0;
  const now = new Date();
  await prisma.notification.updateMany({
    where: { id: { in: rows.map((row) => row.id) } },
    data: { dismissedAt: now },
  });
  for (const row of rows) emitNotificationDismissed(userId, row.id);
  await publishUnreadSummary(userId);
  return rows.length;
}

export async function muteTarget(
  userId: string,
  targetType: "workspace" | "channel",
  targetId: string,
  minutes: number | null,
): Promise<void> {
  if (targetType === "workspace") {
    await requireWorkspaceMembership(userId, targetId);
  } else {
    await requireChannelAccess(userId, targetId);
  }
  const mutedUntil = minutes === null ? null : new Date(Date.now() + minutes * 60_000);
  const eventId = await prisma.$transaction(async (tx) => {
    const mute = await tx.notificationMute.upsert({
      where: {
        userId_targetType_targetId: { userId, targetType, targetId },
      },
      create: { userId, targetType, targetId, mutedUntil },
      update: { mutedUntil },
    });
    return (
      await appendSyncEvent(tx, {
        scopeKind: "user",
        scopeId: userId,
        type: "conversation.muted",
        entityType: "notification_mute",
        entityId: mute.id,
        actorId: userId,
        payload: { targetType, targetId, mutedUntil: mutedUntil?.toISOString() ?? null },
      })
    ).id;
  });
  await dispatchSyncEvent(eventId);
}

export async function unmuteTarget(
  userId: string,
  targetType: "workspace" | "channel",
  targetId: string,
): Promise<void> {
  if (targetType === "workspace") {
    await requireWorkspaceMembership(userId, targetId);
  } else {
    await requireChannelAccess(userId, targetId);
  }
  const mute = await prisma.notificationMute.findUnique({
    where: { userId_targetType_targetId: { userId, targetType, targetId } },
  });
  if (!mute) return;
  const eventId = await prisma.$transaction(async (tx) => {
    await tx.notificationMute.delete({ where: { id: mute.id } });
    return (
      await appendSyncEvent(tx, {
        scopeKind: "user",
        scopeId: userId,
        type: "conversation.unmuted",
        entityType: "notification_mute",
        entityId: mute.id,
        actorId: userId,
        payload: { targetType, targetId },
      })
    ).id;
  });
  await dispatchSyncEvent(eventId);
}

export async function getEffectivePreferences(
  userId: string,
): Promise<NotificationPreferencesInput> {
  return getNotificationPreferences(userId);
}

export function parsePreferences(raw: unknown): NotificationPreferencesInput {
  return notificationPreferencesSchema.parse(raw);
}
