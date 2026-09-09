import assert from "node:assert/strict";
import test from "node:test";
import { NOTIFICATION_RETENTION, SECURITY_NOTIFICATION_TYPES } from "@orrbit/shared";
import { notificationTypesForTab } from "./notification-retention.js";

test("retention policy is deliberate and documented", () => {
  assert.equal(NOTIFICATION_RETENTION.transientDays, 30);
  assert.equal(NOTIFICATION_RETENTION.readTransientDays, 14);
  assert.equal(NOTIFICATION_RETENTION.importantDays, 180);
  assert.ok(SECURITY_NOTIFICATION_TYPES.includes("PASSWORD_CHANGED"));
});

test("tabs map to concrete type sets without raw UI enums", () => {
  assert.ok(notificationTypesForTab("mentions")?.includes("PERSONAL_MENTION"));
  assert.ok(notificationTypesForTab("messages")?.includes("DIRECT_MESSAGE"));
  assert.ok(notificationTypesForTab("calls")?.includes("VOICE_CALL_MISSED"));
  assert.equal(notificationTypesForTab("all"), null);
});
