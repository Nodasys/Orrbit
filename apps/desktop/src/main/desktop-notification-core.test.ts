import assert from "node:assert/strict";
import { test } from "node:test";
import {
  rememberStableNotification,
  resolveNativeNotificationContent,
} from "./desktop-notification-core.js";

test("native notifications are deduplicated and the identity cache stays bounded", () => {
  const ids = new Set<string>();
  assert.equal(rememberStableNotification(ids, "a", 2), true);
  assert.equal(rememberStableNotification(ids, "a", 2), false);
  assert.equal(rememberStableNotification(ids, "b", 2), true);
  assert.equal(rememberStableNotification(ids, "c", 2), true);
  assert.deepEqual([...ids], ["b", "c"]);
});

test("main-process lock and E2EE policies remove every renderer-supplied sensitive field", () => {
  const sensitive = [
    "message text",
    "draft text",
    "quoted text",
    "https://secret.example/path",
    "link preview title",
    "filename.pdf",
    "attachment caption",
    "invite-code",
    "protocol-ciphertext",
    "public-key-package",
    "verification-code",
  ].join(" | ");
  const payload = {
    title: sensitive,
    body: sensitive,
    conversationSecurityMode: "END_TO_END_ENCRYPTED" as const,
  };

  for (const locked of [false, true]) {
    const content = resolveNativeNotificationContent(payload, locked);
    assert.deepEqual(content, { title: "Orrbit", body: "New encrypted message" });
    assert.equal(content.title.includes(sensitive), false);
    assert.equal(content.body.includes(sensitive), false);
  }

  assert.deepEqual(
    resolveNativeNotificationContent(
      { ...payload, conversationSecurityMode: "SERVER_ENCRYPTED" },
      true,
    ),
    { title: "Orrbit", body: "You have a new notification" },
  );
});
