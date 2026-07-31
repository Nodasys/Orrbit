import {
  DISPLAY_PRESENCE_STATUSES,
  normalizeDisplayPresence,
  type DisplayPresenceStatus,
} from "@orrbit/shared";

export function visibleDmPresence(value: string | null): DisplayPresenceStatus | null {
  if (value === "invisible") return "offline";
  return DISPLAY_PRESENCE_STATUSES.includes(value as DisplayPresenceStatus)
    ? normalizeDisplayPresence(value)
    : null;
}
