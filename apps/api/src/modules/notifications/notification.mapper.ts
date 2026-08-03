import {
  NOTIFICATION_TYPE_REGISTRY,
  type NotificationDTO,
  type NotificationType,
  redactSpoilers,
} from "@orrbit/shared";
import type { Notification, NotificationPriority } from "@prisma/client";

export function toNotificationDTO(row: Notification): NotificationDTO {
  const type = row.type as NotificationType;
  const def = NOTIFICATION_TYPE_REGISTRY[type];
  return {
    id: row.id,
    type,
    priority: row.priority as NotificationDTO["priority"],
    workspaceId: row.workspaceId,
    channelId: row.channelId,
    conversationId: row.conversationId,
    messageId: row.messageId,
    actorUserId: row.actorUserId,
    titleKey: row.titleKey,
    preview: row.preview,
    conversationSecurityMode: row.conversationSecurityMode,
    createdAt: row.createdAt.toISOString(),
    readAt: row.readAt?.toISOString() ?? null,
    dismissedAt: row.dismissedAt?.toISOString() ?? null,
    countsAsImportant: row.countsAsImportant || Boolean(def?.countsAsImportant),
    metadata: (row.metadata ?? {}) as Record<string, unknown>,
  };
}

export function previewFromContent(content: string, max = 160): string {
  const normalized = redactSpoilers(content).replace(/\s+/g, " ").trim();
  if (normalized.length <= max) return normalized;
  return `${normalized.slice(0, max - 1)}…`;
}

export function mapPriority(type: NotificationType): NotificationPriority {
  const def = NOTIFICATION_TYPE_REGISTRY[type];
  return (def?.priority ?? "normal") as NotificationPriority;
}
