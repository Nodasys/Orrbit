export function rememberStableNotification(ids: Set<string>, id: string, limit = 500): boolean {
  if (ids.has(id)) return false;
  ids.add(id);
  if (ids.size > limit) ids.delete(ids.values().next().value!);
  return true;
}

export function resolveNativeNotificationContent(
  payload: {
    title: string;
    body: string;
    conversationSecurityMode: "SERVER_ENCRYPTED" | "END_TO_END_ENCRYPTED" | null;
  },
  screenLocked: boolean,
): { title: string; body: string } {
  if (payload.conversationSecurityMode === "END_TO_END_ENCRYPTED") {
    return { title: "Orrbit", body: "New encrypted message" };
  }
  if (screenLocked) {
    return { title: "Orrbit", body: "You have a new notification" };
  }
  return {
    title: payload.title || "Orrbit",
    body: payload.body,
  };
}
