export type CloseBehavior = "tray" | "taskbar" | "quit" | "ask";
export type WindowCloseAction = "hide" | "minimize" | "quit" | "allow";

export function windowCloseAction(input: {
  isQuitting: boolean;
  behavior: Exclude<CloseBehavior, "ask">;
  hasTray: boolean;
}): WindowCloseAction {
  if (input.isQuitting) return "allow";
  if (input.behavior === "quit") return "quit";
  return input.behavior === "taskbar" || !input.hasTray ? "minimize" : "hide";
}
export type NotificationPrivacy = "preview" | "sender" | "generic";
export type ManualPresence = "online" | "away" | "do_not_disturb" | "invisible";
export type DesktopConnection = "connected" | "connecting" | "disconnected";
export type RecentConversationKind = "dm" | "channel";

export interface RecentConversation {
  id: string;
  kind: RecentConversationKind;
  label: string;
  unreadCount: number;
  updatedAt: string;
}

export interface DesktopRendererState {
  authenticated: boolean;
  connection: DesktopConnection;
  unreadCount: number;
  hasUnread: boolean;
  showTaskbarBadge: boolean;
  presence: ManualPresence;
  locked: boolean;
  recent: RecentConversation[];
}

export interface ByteProgress {
  transferred: number;
  total: number | null;
  state?: "normal" | "paused" | "error" | "indeterminate";
}

export const DEFAULT_DESKTOP_STATE: DesktopRendererState = {
  authenticated: false,
  connection: "disconnected",
  unreadCount: 0,
  hasUnread: false,
  showTaskbarBadge: true,
  presence: "online",
  locked: false,
  recent: [],
};

const PRESENCES = new Set<ManualPresence>([
  "online",
  "away",
  "do_not_disturb",
  "invisible",
]);
const CONNECTIONS = new Set<DesktopConnection>([
  "connected",
  "connecting",
  "disconnected",
]);
const RECENT_KINDS = new Set<RecentConversationKind>(["dm", "channel"]);

function finiteCount(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(0, Math.floor(value))
    : 0;
}

export function sanitizeDesktopState(value: unknown): DesktopRendererState {
  if (!value || typeof value !== "object") {
    throw new Error("Invalid desktop state");
  }
  const input = value as Partial<DesktopRendererState>;
  if (
    typeof input.authenticated !== "boolean" ||
    typeof input.hasUnread !== "boolean" ||
    typeof input.showTaskbarBadge !== "boolean" ||
    typeof input.locked !== "boolean" ||
    !CONNECTIONS.has(input.connection as DesktopConnection) ||
    !PRESENCES.has(input.presence as ManualPresence) ||
    !Array.isArray(input.recent)
  ) {
    throw new Error("Invalid desktop state");
  }

  const recent = input.recent.slice(0, 5).map((item) => {
    if (
      !item ||
      typeof item !== "object" ||
      typeof item.id !== "string" ||
      !item.id ||
      typeof item.label !== "string" ||
      !item.label.trim() ||
      typeof item.updatedAt !== "string" ||
      !RECENT_KINDS.has(item.kind as RecentConversationKind)
    ) {
      throw new Error("Invalid recent conversation");
    }
    return {
      id: item.id.slice(0, 200),
      kind: item.kind as RecentConversationKind,
      label: item.label.trim().slice(0, 80),
      unreadCount: finiteCount(item.unreadCount),
      updatedAt: item.updatedAt,
    };
  });

  return {
    authenticated: input.authenticated,
    connection: input.connection as DesktopConnection,
    unreadCount: finiteCount(input.unreadCount),
    hasUnread: input.hasUnread,
    showTaskbarBadge: input.showTaskbarBadge,
    presence: input.presence as ManualPresence,
    locked: input.locked,
    recent,
  };
}

export function tooltipFor(
  state: DesktopRendererState,
  pauseUntil: string | null,
  now = Date.now(),
): string {
  if (state.locked) return "Orrbit — Locked";
  if (state.presence === "do_not_disturb") return "Orrbit — Do Not Disturb";
  if (isNotificationPauseActive(pauseUntil, now)) {
    return `Orrbit — Notifications paused${pauseRemaining(pauseUntil, now)}`;
  }
  if (state.unreadCount > 0) {
    return `Orrbit — ${state.unreadCount} unread message${state.unreadCount === 1 ? "" : "s"}`;
  }
  if (state.connection === "connecting") return "Orrbit — Reconnecting";
  if (state.connection === "disconnected") return "Orrbit — Offline";
  return "Orrbit — Connected";
}

export function isNotificationPauseActive(
  pauseUntil: string | null,
  now = Date.now(),
): boolean {
  if (pauseUntil === "indefinite") return true;
  if (!pauseUntil) return false;
  const end = Date.parse(pauseUntil);
  return Number.isFinite(end) && end > now;
}

export function pauseRemaining(pauseUntil: string | null, now = Date.now()): string {
  if (pauseUntil === "indefinite") return " until resumed";
  if (!pauseUntil) return "";
  const remaining = Date.parse(pauseUntil) - now;
  if (!Number.isFinite(remaining) || remaining <= 0) return "";
  const minutes = Math.ceil(remaining / 60_000);
  if (minutes < 60) return ` (${minutes}m remaining)`;
  const hours = Math.ceil(minutes / 60);
  return ` (${hours}h remaining)`;
}

export function pauseEnd(
  duration: "15m" | "1h" | "8h" | "tomorrow" | "indefinite",
  now = new Date(),
): string {
  if (duration === "indefinite") return "indefinite";
  const end = new Date(now);
  if (duration === "tomorrow") {
    end.setDate(end.getDate() + 1);
    end.setHours(8, 0, 0, 0);
  } else {
    end.setTime(end.getTime() + { "15m": 15, "1h": 60, "8h": 480 }[duration] * 60_000);
  }
  return end.toISOString();
}

export function badgeLabel(count: number, hasUnread: boolean): string | null {
  if (count > 9) return "9+";
  if (count > 0) return String(count);
  return hasUnread ? "dot" : null;
}

export function aggregateByteProgress(
  operations: ByteProgress[],
): { value: number; state: "normal" | "paused" | "error" | "indeterminate" } | null {
  if (operations.length === 0) return null;
  if (operations.some((item) => item.state === "error")) return { value: 1, state: "error" };
  if (operations.some((item) => item.total == null || item.total <= 0)) {
    return { value: 2, state: "indeterminate" };
  }
  const total = operations.reduce((sum, item) => sum + (item.total ?? 0), 0);
  const transferred = operations.reduce(
    (sum, item) => sum + Math.min(item.total ?? 0, Math.max(0, item.transferred)),
    0,
  );
  return {
    value: total > 0 ? transferred / total : 0,
    state: operations.some((item) => item.state === "paused") ? "paused" : "normal",
  };
}

export function shouldFlashForAttention(options: {
  focused: boolean;
  muted: boolean;
  doNotDisturb: boolean;
  enabled: boolean;
  important: boolean;
}): boolean {
  return (
    options.important &&
    options.enabled &&
    !options.focused &&
    !options.muted &&
    !options.doNotDisturb
  );
}

export function visibleRecentConversations(options: {
  recent: RecentConversation[];
  locked: boolean;
  enabled: boolean;
}): RecentConversation[] {
  if (options.locked || !options.enabled) return [];
  return options.recent.slice(0, 5);
}

export function findDesktopLaunchAction(
  argv: string[],
): "new-message" | "open-unread" | "open-settings" | "quit" | null {
  const value = argv.find((item) => item.startsWith("--action="))?.slice(9);
  return value === "new-message" ||
    value === "open-unread" ||
    value === "open-settings" ||
    value === "quit"
    ? value
    : null;
}
