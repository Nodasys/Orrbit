import type { NotificationDTO } from "@orrbit/shared";

export function nativeNotificationText(
  notification: NotificationDTO,
  privacy: "preview" | "sender" | "generic",
  screenLocked = false,
): { title: string; body: string } {
  if (notification.conversationSecurityMode === "END_TO_END_ENCRYPTED") {
    return { title: "Orrbit", body: "New encrypted message" };
  }
  if (screenLocked || privacy === "generic") {
    return { title: "Orrbit", body: "You have a new notification" };
  }
  const sender =
    typeof notification.metadata?.actorDisplayName === "string"
      ? notification.metadata.actorDisplayName.slice(0, 100)
      : null;
  if (privacy === "sender") {
    return {
      title: sender ?? "Orrbit",
      body: sender ? `New message from ${sender}` : "New Orrbit notification",
    };
  }
  return {
    title: sender ?? "Orrbit",
    body: notification.preview ?? "New Orrbit notification",
  };
}
