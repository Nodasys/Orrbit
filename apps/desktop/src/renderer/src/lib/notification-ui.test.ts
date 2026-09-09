import assert from "node:assert/strict";
import test from "node:test";
import {
  assertFriendlyNotificationLabel,
  formatNotificationRelative,
  groupNotifications,
  notificationIcon,
  notificationKindKey,
} from "./notification-ui.js";
import type { NotificationDTO } from "@orrbit/shared";

function note(
  partial: Partial<NotificationDTO> & Pick<NotificationDTO, "id" | "type">,
): NotificationDTO {
  return {
    priority: "normal",
    workspaceId: null,
    channelId: "11111111-1111-1111-1111-111111111111",
    conversationId: null,
    messageId: null,
    actorUserId: "22222222-2222-2222-2222-222222222222",
    titleKey: "x",
    preview: "hello",
    conversationSecurityMode: null,
    metadata: { actorDisplayName: "Kevin" },
    countsAsImportant: false,
    readAt: null,
    dismissedAt: null,
    createdAt: new Date().toISOString(),
    ...partial,
  };
}

test("notification labels never expose raw enums or emoji", () => {
  assert.equal(assertFriendlyNotificationLabel("Direct message"), true);
  assert.equal(assertFriendlyNotificationLabel("DIRECT_MESSAGE"), false);
  assert.equal(assertFriendlyNotificationLabel("DM_CONTACT_ACCEPTED"), false);
  assert.equal(assertFriendlyNotificationLabel("🔔 Alert"), false);
});

test("icons are SVG icon names for major notification kinds", () => {
  assert.equal(notificationIcon("PERSONAL_MENTION"), "at");
  assert.equal(notificationIcon("VOICE_CALL_MISSED"), "phone");
  assert.equal(notificationIcon("DIRECT_MESSAGE"), "message");
  assert.equal(notificationIcon("INSTANCE_INVITATION"), "team");
  assert.equal(notificationIcon("UPDATE_AVAILABLE"), "download");
});

test("kind keys are friendly categories", () => {
  assert.equal(notificationKindKey("DIRECT_MESSAGE"), "directMessage");
  assert.equal(notificationKindKey("PERSONAL_MENTION"), "mention");
  assert.equal(notificationKindKey("VOICE_CALL_MISSED"), "missedCall");
});

test("groups repeated same-actor messages but keeps mentions separate", () => {
  const now = Date.now();
  const items = [
    note({
      id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
      type: "DIRECT_MESSAGE",
      createdAt: new Date(now).toISOString(),
    }),
    note({
      id: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb",
      type: "DIRECT_MESSAGE",
      createdAt: new Date(now - 60_000).toISOString(),
    }),
    note({
      id: "cccccccc-cccc-cccc-cccc-cccccccccccc",
      type: "PERSONAL_MENTION",
      createdAt: new Date(now - 90_000).toISOString(),
    }),
  ];
  const rows = groupNotifications(items);
  assert.equal(rows.length, 2);
  assert.equal(rows[0]?.count, 2);
  assert.equal(rows[1]?.count, 1);
  assert.equal(rows[1]?.primary.type, "PERSONAL_MENTION");
});

test("relative timestamps stay compact", () => {
  const now = Date.now();
  assert.equal(formatNotificationRelative(new Date(now).toISOString(), now), "now");
  assert.equal(formatNotificationRelative(new Date(now - 5 * 60_000).toISOString(), now), "5m");
});
