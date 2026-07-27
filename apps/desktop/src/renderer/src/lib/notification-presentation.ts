import type { NotificationDTO } from "@orrbit/shared";

export function nativeNotificationText(
  notification: NotificationDTO,
  privacy: "preview" | "sender" | "generic",
): { title: string; body: string } {
  if (privacy === "generic") {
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

