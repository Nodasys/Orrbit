/** User-selected presence stored in PostgreSQL. */
export const MANUAL_PRESENCE_STATUSES = ["online", "away", "do_not_disturb", "invisible"] as const;
export type ManualPresenceStatus = (typeof MANUAL_PRESENCE_STATUSES)[number];

/** @deprecated Use ManualPresenceStatus */
export const USER_PRESENCE_STATUSES = MANUAL_PRESENCE_STATUSES;
/** @deprecated Use ManualPresenceStatus */
export type UserPresenceStatus = ManualPresenceStatus;

export const ACTIVITY_STATES = ["active", "idle", "disconnected"] as const;
export type ActivityState = (typeof ACTIVITY_STATES)[number];

/** Resolved presence shown in the UI and member lists. */
export const DISPLAY_PRESENCE_STATUSES = ["online", "away", "do_not_disturb", "offline"] as const;
export type DisplayPresenceStatus = (typeof DISPLAY_PRESENCE_STATUSES)[number];

export function normalizeManualPresence(value: unknown): ManualPresenceStatus {
  if (
    value === "online" ||
    value === "away" ||
    value === "do_not_disturb" ||
    value === "invisible"
  ) {
    return value;
  }
  if (value === "idle") return "away";
  return "online";
}

export function computeEffectivePresence({
  manualStatus,
  activityState,
  isConnected,
}: {
  manualStatus: ManualPresenceStatus;
  activityState: ActivityState;
  isConnected: boolean;
}): DisplayPresenceStatus {
  if (!isConnected || activityState === "disconnected") return "offline";
  if (manualStatus === "invisible") return "offline";
  if (manualStatus === "away") return "away";
  // DND is sticky while connected — inactivity must not demote it to Away.
  if (manualStatus === "do_not_disturb") return "do_not_disturb";
  return activityState === "idle" ? "away" : "online";
}

/** @deprecated Use computeEffectivePresence */
export function resolveDisplayPresence(
  selectedStatus: ManualPresenceStatus,
  isConnected: boolean,
  activityState: ActivityState = isConnected ? "active" : "disconnected",
): DisplayPresenceStatus {
  return computeEffectivePresence({
    manualStatus: normalizeManualPresence(selectedStatus),
    activityState,
    isConnected,
  });
}

export const DISPLAY_PRESENCE_SORT_ORDER: Record<DisplayPresenceStatus, number> = {
  online: 0,
  away: 1,
  do_not_disturb: 2,
  offline: 3,
};

export function normalizeDisplayPresence(value: unknown): DisplayPresenceStatus {
  if (value === "online" || value === "away" || value === "do_not_disturb" || value === "offline") {
    return value;
  }
  return "offline";
}
