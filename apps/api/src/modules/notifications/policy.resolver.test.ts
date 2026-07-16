import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { notificationPreferencesSchema } from "@orrbit/shared";
import { resolveNotificationPolicy } from "./policy.resolver.js";

const basePrefs = notificationPreferencesSchema.parse({});

describe("resolveNotificationPolicy", () => {
  test("ordinary channel message increments unread but not important badge or desktop", () => {
    const decision = resolveNotificationPolicy({
      type: "CHANNEL_MESSAGE",
      preferences: basePrefs,
      mute: { workspaceMuted: false, channelMuted: false },
      presenceStatus: "online",
      workspaceId: "11111111-1111-1111-1111-111111111111",
      channelId: "22222222-2222-2222-2222-222222222222",
    });
    assert.equal(decision.incrementUnread, true);
    assert.equal(decision.incrementImportantBadge, false);
    assert.equal(decision.createPersistent, false);
    assert.equal(decision.showDesktop, false);
  });

  test("personal mention creates important persistent notification and desktop", () => {
    const decision = resolveNotificationPolicy({
      type: "PERSONAL_MENTION",
      preferences: basePrefs,
      mute: { workspaceMuted: false, channelMuted: false },
      presenceStatus: "online",
      workspaceId: "11111111-1111-1111-1111-111111111111",
      channelId: "22222222-2222-2222-2222-222222222222",
    });
    assert.equal(decision.createPersistent, true);
    assert.equal(decision.incrementImportantBadge, true);
    assert.equal(decision.showDesktop, true);
    assert.equal(decision.playSound, true);
  });

  test("do not disturb stores notification but suppresses desktop and sound", () => {
    const decision = resolveNotificationPolicy({
      type: "PERSONAL_MENTION",
      preferences: basePrefs,
      mute: { workspaceMuted: false, channelMuted: false },
      presenceStatus: "do_not_disturb",
      workspaceId: "11111111-1111-1111-1111-111111111111",
      channelId: "22222222-2222-2222-2222-222222222222",
    });
    assert.equal(decision.createPersistent, true);
    assert.equal(decision.incrementImportantBadge, true);
    assert.equal(decision.showDesktop, false);
    assert.equal(decision.playSound, false);
  });

  test("active conversation suppresses unread and desktop", () => {
    const decision = resolveNotificationPolicy({
      type: "CHANNEL_MESSAGE",
      preferences: basePrefs,
      mute: { workspaceMuted: false, channelMuted: false },
      presenceStatus: "online",
      recipientViewingTarget: true,
    });
    assert.equal(decision.incrementUnread, false);
    assert.equal(decision.showDesktop, false);
  });

  test("muted channel suppresses ordinary desktop but can keep mentions", () => {
    const decision = resolveNotificationPolicy({
      type: "PERSONAL_MENTION",
      preferences: { ...basePrefs, suppressMentionsWhileMuted: false },
      mute: { workspaceMuted: false, channelMuted: true },
      presenceStatus: "online",
      channelId: "22222222-2222-2222-2222-222222222222",
    });
    assert.equal(decision.createPersistent, true);
    assert.equal(decision.showDesktop, false);
    assert.equal(decision.playSound, false);
  });

  test("channel override nothing blocks ordinary messages", () => {
    const channelId = "22222222-2222-2222-2222-222222222222";
    const decision = resolveNotificationPolicy({
      type: "CHANNEL_MESSAGE",
      preferences: {
        ...basePrefs,
        channelOverrides: { [channelId]: "nothing" },
      },
      mute: { workspaceMuted: false, channelMuted: false },
      presenceStatus: "online",
      channelId,
    });
    assert.equal(decision.incrementUnread, false);
    assert.equal(decision.createPersistent, false);
  });
});
