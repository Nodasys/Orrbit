import assert from "node:assert/strict";
import { test } from "node:test";
import type { NotificationDTO } from "@orrbit/shared";
import { nativeNotificationText } from "./notification-presentation.js";

const notification = {
  type: "DM_MESSAGE",
  preview: "Sensitive preview",
  metadata: { actorDisplayName: "Alice" },
} as unknown as NotificationDTO;

test("native notification privacy never leaks previews in sender or generic modes", () => {
  assert.deepEqual(nativeNotificationText(notification, "preview"), {
    title: "Alice",
    body: "Sensitive preview",
  });
  assert.deepEqual(nativeNotificationText(notification, "sender"), {
    title: "Alice",
    body: "New message from Alice",
  });
  assert.deepEqual(nativeNotificationText(notification, "generic"), {
    title: "Orrbit",
    body: "You have a new notification",
  });
});
