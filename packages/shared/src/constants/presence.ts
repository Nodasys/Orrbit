/** User-selected presence stored in PostgreSQL. */
export const USER_PRESENCE_STATUSES = [
  "online",
  "idle",
  "do_not_disturb",
  "invisible",
] as const;
export type UserPresenceStatus = (typeof USER_PRESENCE_STATUSES)[number];

/** Resolved presence shown in the UI and member lists. */
export const DISPLAY_PRESENCE_STATUSES = [
  "online",
  "away",
  "do_not_disturb",
  "offline",
] as const;
export type DisplayPresenceStatus = (typeof DISPLAY_PRESENCE_STATUSES)[number];

export function resolveDisplayPresence(
  selectedStatus: UserPresenceStatus,
  isConnected: boolean,
): DisplayPresenceStatus {
  if (!isConnected || selectedStatus === "invisible") return "offline";
  if (selectedStatus === "idle") return "away";
  if (selectedStatus === "do_not_disturb") return "do_not_disturb";
  return "online";
}

export const DISPLAY_PRESENCE_SORT_ORDER: Record<DisplayPresenceStatus, number> = {
  online: 0,
  away: 1,
  do_not_disturb: 2,
  offline: 3,
};

export function normalizeDisplayPresence(value: unknown): DisplayPresenceStatus {
  if (
    value === "online" ||
    value === "away" ||
    value === "do_not_disturb" ||
    value === "offline"
  ) {
    return value;
  }
  return "offline";
}
