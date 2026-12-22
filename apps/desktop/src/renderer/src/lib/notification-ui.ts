import {
  CALL_NOTIFICATION_TYPES,
  INVITE_NOTIFICATION_TYPES,
  MENTION_NOTIFICATION_TYPES,
  MESSAGE_NOTIFICATION_TYPES,
  type NotificationDTO,
  SECURITY_NOTIFICATION_TYPES,
} from "@orrbit/shared";
import type { IconName } from "../components/ui/Icons.js";

export type NotificationFilterId =
  | "all"
  | "unread"
  | "mentions"
  | "messages"
  | "calls"
  | "invites"
  | "other";

export interface NotificationDisplayRow {
  key: string;
  kind: "single" | "group";
  primary: NotificationDTO;
  count: number;
  ids: string[];
}

function actorName(notification: NotificationDTO): string | null {
  const name = notification.metadata?.actorDisplayName;
  return typeof name === "string" && name.trim() ? name.trim().slice(0, 80) : null;
}

export function notificationIcon(type: string): IconName {
  if ((MENTION_NOTIFICATION_TYPES as readonly string[]).includes(type)) return "at";
  if ((CALL_NOTIFICATION_TYPES as readonly string[]).includes(type)) return "phone";
  if ((INVITE_NOTIFICATION_TYPES as readonly string[]).includes(type)) {
    return type === "DM_CONTACT_REQUEST" || type === "DM_CONTACT_ACCEPTED" ? "userPlus" : "team";
  }
  if ((SECURITY_NOTIFICATION_TYPES as readonly string[]).includes(type)) {
    return type === "UPDATE_AVAILABLE" ? "download" : "info";
  }
  if (type === "DIRECT_MESSAGE" || type === "DM_MESSAGE_REQUEST") return "message";
  if (type === "FEEDBACK_UPDATED") return "lightbulb";
  return "bell";
}

/** Friendly category label key under notifications.kinds.* — never raw enums. */
export function notificationKindKey(type: string): string {
  if ((MENTION_NOTIFICATION_TYPES as readonly string[]).includes(type)) return "mention";
  if ((CALL_NOTIFICATION_TYPES as readonly string[]).includes(type)) {
    return type === "VOICE_CALL_MISSED" ? "missedCall" : "incomingCall";
  }
  if (type === "DIRECT_MESSAGE" || type === "DM_MESSAGE_REQUEST") return "directMessage";
  if (type === "CHANNEL_MESSAGE") return "channelMessage";
  if (
    type === "MESSAGE_REPLY" ||
    type === "THREAD_REPLY" ||
    type === "FOLLOWED_CONVERSATION_REPLY"
  ) {
    return "reply";
  }
  if (type === "INSTANCE_INVITATION") return "invite";
  if (type === "DM_CONTACT_REQUEST") return "contactRequest";
  if (type === "DM_CONTACT_ACCEPTED") return "contactAccepted";
  if (type === "FEEDBACK_UPDATED") return "feedback";
  if ((SECURITY_NOTIFICATION_TYPES as readonly string[]).includes(type)) return "system";
  if ((INVITE_NOTIFICATION_TYPES as readonly string[]).includes(type)) return "membership";
  return "activity";
}

export function notificationTitleParts(notification: NotificationDTO): {
  kindKey: string;
  actor: string | null;
  preview: string | null;
} {
  return {
    kindKey: notificationKindKey(notification.type),
    actor: actorName(notification),
    preview: notification.preview?.trim() || null,
  };
}

function groupKey(notification: NotificationDTO): string | null {
  if (!(MESSAGE_NOTIFICATION_TYPES as readonly string[]).includes(notification.type)) return null;
  if (
    (MENTION_NOTIFICATION_TYPES as readonly string[]).includes(notification.type) ||
    notification.type === "MESSAGE_REPLY" ||
    notification.type === "THREAD_REPLY"
  ) {
    return null;
  }
  const actor = notification.actorUserId ?? "unknown";
  const target =
    (typeof notification.metadata?.dmConversationId === "string"
      ? notification.metadata.dmConversationId
      : null) ??
    notification.channelId ??
    notification.conversationId ??
    "none";
  return `${notification.type}:${actor}:${target}`;
}

/** Group consecutive same-actor message activity within a 15-minute window. */
export function groupNotifications(items: NotificationDTO[]): NotificationDisplayRow[] {
  const rows: NotificationDisplayRow[] = [];
  for (const item of items) {
    const key = groupKey(item);
    const previous = rows[rows.length - 1];
    if (
      key &&
      previous?.kind === "group" &&
      previous.key === key &&
      Math.abs(
        new Date(previous.primary.createdAt).getTime() - new Date(item.createdAt).getTime(),
      ) <
        15 * 60_000
    ) {
      previous.count += 1;
      previous.ids.push(item.id);
      if (!previous.primary.readAt && item.readAt) {
        /* keep unread primary */
      } else if (!item.readAt) {
        previous.primary = item;
      }
      continue;
    }
    rows.push({
      key: key ?? item.id,
      kind: key ? "group" : "single",
      primary: item,
      count: 1,
      ids: [item.id],
    });
  }
  return rows;
}

export function formatNotificationRelative(iso: string, now = Date.now()): string {
  const delta = now - new Date(iso).getTime();
  const minutes = Math.floor(delta / 60_000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days}d`;
  return new Date(iso).toLocaleDateString();
}

/** Guard: notification UI strings must never be raw SCREAMING_SNAKE enums or emoji. */
export function assertFriendlyNotificationLabel(label: string): boolean {
  if (!label.trim()) return false;
  if (/^[A-Z][A-Z0-9]+(?:_[A-Z0-9]+)+$/.test(label)) return false;
  if (/\p{Extended_Pictographic}/u.test(label)) return false;
  return true;
}
