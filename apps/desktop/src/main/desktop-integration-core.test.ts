import assert from "node:assert/strict";
import { test } from "node:test";
import {
  aggregateByteProgress,
  badgeLabel,
  findDesktopLaunchAction,
  isNotificationPauseActive,
  pauseEnd,
  sanitizeDesktopState,
  shouldFlashForAttention,
  tooltipFor,
  visibleRecentConversations,
  windowCloseAction,
} from "./desktop-integration-core.js";

const connectedState = sanitizeDesktopState({
  authenticated: true,
  connection: "connected",
  unreadCount: 0,
  hasUnread: false,
  showTaskbarBadge: true,
  presence: "online",
  locked: false,
  recent: [],
});

test("validates renderer state and bounds native menu data", () => {
  const state = sanitizeDesktopState({
    ...connectedState,
    unreadCount: 3.8,
    recent: Array.from({ length: 8 }, (_, index) => ({
      id: String(index),
      kind: "dm",
      label: ` Conversation ${index} `,
      unreadCount: index,
      updatedAt: "2026-07-27T10:00:00.000Z",
    })),
  });
  assert.equal(state.unreadCount, 3);
  assert.equal(state.recent.length, 5);
  assert.equal(state.recent[0]?.label, "Conversation 0");
  assert.throws(() => sanitizeDesktopState({ ...connectedState, connection: "hacked" }));
  assert.throws(() =>
    sanitizeDesktopState({
      ...connectedState,
      recent: [{ id: "../secret", kind: "file", label: "Bad", updatedAt: "" }],
    }),
  );
});

test("derives connected, reconnecting, unread, DND, paused and locked tooltips", () => {
  assert.equal(tooltipFor(connectedState, null), "Orrbit — Connected");
  assert.equal(
    tooltipFor({ ...connectedState, connection: "connecting" }, null),
    "Orrbit — Reconnecting",
  );
  assert.equal(
    tooltipFor({ ...connectedState, unreadCount: 3, hasUnread: true }, null),
    "Orrbit — 3 unread messages",
  );
  assert.equal(
    tooltipFor({ ...connectedState, presence: "do_not_disturb" }, null),
    "Orrbit — Do Not Disturb",
  );
  assert.match(
    tooltipFor(connectedState, "2026-07-27T12:00:00.000Z", Date.parse("2026-07-27T11:00:00Z")),
    /Notifications paused/,
  );
  assert.equal(
    tooltipFor({ ...connectedState, locked: true }, null),
    "Orrbit — Locked",
  );
});

test("restores pause state and expires finite pauses without polling", () => {
  const now = new Date("2026-07-27T10:00:00.000Z");
  const oneHour = pauseEnd("1h", now);
  assert.equal(oneHour, "2026-07-27T11:00:00.000Z");
  assert.equal(isNotificationPauseActive(oneHour, now.getTime()), true);
  assert.equal(isNotificationPauseActive(oneHour, Date.parse(oneHour)), false);
  assert.equal(isNotificationPauseActive("indefinite", Date.now()), true);
  const tomorrow = new Date(pauseEnd("tomorrow", now));
  assert.equal(tomorrow.getDate(), new Date(now).getDate() + 1);
  assert.equal(tomorrow.getHours(), 8);
});

test("uses compact unread overlays and clears them at zero", () => {
  assert.equal(badgeLabel(1, true), "1");
  assert.equal(badgeLabel(9, true), "9");
  assert.equal(badgeLabel(10, true), "9+");
  assert.equal(badgeLabel(0, true), "dot");
  assert.equal(badgeLabel(0, false), null);
});

test("weights concurrent taskbar progress by bytes", () => {
  assert.deepEqual(
    aggregateByteProgress([
      { transferred: 50, total: 100 },
      { transferred: 900, total: 900 },
    ]),
    { value: 0.95, state: "normal" },
  );
  assert.deepEqual(
    aggregateByteProgress([{ transferred: 1, total: null }]),
    { value: 2, state: "indeterminate" },
  );
  assert.deepEqual(
    aggregateByteProgress([{ transferred: 10, total: 100, state: "error" }]),
    { value: 1, state: "error" },
  );
  assert.equal(aggregateByteProgress([]), null);
});

test("privacy and lock state hide native recent conversations", () => {
  const recent = [
    {
      id: "a",
      kind: "dm" as const,
      label: "Alice",
      unreadCount: 2,
      updatedAt: "2026-07-27T10:00:00.000Z",
    },
  ];
  assert.equal(visibleRecentConversations({ recent, locked: false, enabled: true }).length, 1);
  assert.equal(visibleRecentConversations({ recent, locked: true, enabled: true }).length, 0);
  assert.equal(visibleRecentConversations({ recent, locked: false, enabled: false }).length, 0);
});

test("attention respects focus, mute, DND and user preference", () => {
  const base = {
    focused: false,
    muted: false,
    doNotDisturb: false,
    enabled: true,
    important: true,
  };
  assert.equal(shouldFlashForAttention(base), true);
  assert.equal(shouldFlashForAttention({ ...base, focused: true }), false);
  assert.equal(shouldFlashForAttention({ ...base, muted: true }), false);
  assert.equal(shouldFlashForAttention({ ...base, doNotDisturb: true }), false);
  assert.equal(shouldFlashForAttention({ ...base, enabled: false }), false);
  assert.equal(shouldFlashForAttention({ ...base, important: false }), false);
});

test("accepts only explicit jump-list actions", () => {
  assert.equal(findDesktopLaunchAction(["Orrbit.exe", "--action=new-message"]), "new-message");
  assert.equal(findDesktopLaunchAction(["Orrbit.exe", "--action=quit"]), "quit");
  assert.equal(findDesktopLaunchAction(["Orrbit.exe", "--action=../../cmd"]), null);
});

test("window close hides by default but never blocks an explicit or system quit", () => {
  assert.equal(
    windowCloseAction({ isQuitting: false, behavior: "tray", hasTray: true }),
    "hide",
  );
  assert.equal(
    windowCloseAction({ isQuitting: false, behavior: "tray", hasTray: false }),
    "minimize",
  );
  assert.equal(
    windowCloseAction({ isQuitting: false, behavior: "quit", hasTray: true }),
    "quit",
  );
  assert.equal(
    windowCloseAction({ isQuitting: true, behavior: "tray", hasTray: true }),
    "allow",
  );
});
