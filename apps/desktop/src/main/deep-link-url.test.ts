import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { findDeepLink, parseOrrbitDeepLink, validateDeepLinkCommand } from "./deep-link-url.js";

const workspaceId = "11111111-1111-4111-8111-111111111111";
const channelId = "22222222-2222-4222-8222-222222222222";
const messageId = "33333333-3333-4333-8333-333333333333";

describe("Orrbit deep links", () => {
  test("accepts allowlisted actions with opaque tokens", () => {
    assert.deepEqual(parseOrrbitDeepLink("orrbit://reset-password?token=abcdefghijklmnop"), {
      action: "reset-password",
      token: "abcdefghijklmnop",
    });
  });

  test("rejects unknown actions, unsafe protocols and malformed tokens", () => {
    assert.equal(parseOrrbitDeepLink("orrbit://open?token=abcdefghijklmnop"), null);
    assert.equal(parseOrrbitDeepLink("https://example.com/reset?token=abcdefghijklmnop"), null);
    assert.equal(parseOrrbitDeepLink("orrbit://invitation?token=../../secret"), null);
  });

  test("parses every allowlisted navigation shape into typed commands", () => {
    assert.deepEqual(parseOrrbitDeepLink("orrbit://open"), { type: "open" });
    assert.deepEqual(parseOrrbitDeepLink(`orrbit://workspace/${workspaceId}`), {
      type: "open-workspace",
      workspaceId,
    });
    assert.deepEqual(
      parseOrrbitDeepLink(
        `orrbit://workspace/${workspaceId}/channel/${channelId}/message/${messageId}`,
      ),
      { type: "open-message", workspaceId, channelId, messageId },
    );
    assert.deepEqual(parseOrrbitDeepLink(`orrbit://conversation/${channelId}`), {
      type: "open-conversation",
      conversationId: channelId,
    });
    assert.deepEqual(parseOrrbitDeepLink(`orrbit://user/${messageId}`), {
      type: "open-user",
      userId: messageId,
    });
    assert.deepEqual(parseOrrbitDeepLink("orrbit://invite/Invite_2026"), {
      type: "join-invite",
      inviteCode: "Invite_2026",
    });
    assert.deepEqual(
      parseOrrbitDeepLink("orrbit://invite/Invite_2026?instance=https%3A%2F%2Forrbit.example"),
      {
        type: "join-invite",
        inviteCode: "Invite_2026",
        instanceBaseUrl: "https://orrbit.example",
      },
    );
    assert.deepEqual(parseOrrbitDeepLink("orrbit://settings/notifications"), {
      type: "open-settings",
      section: "notifications",
    });
    assert.deepEqual(parseOrrbitDeepLink("orrbit://settings/ideas"), {
      type: "open-settings",
      section: "ideas",
    });
    assert.equal(parseOrrbitDeepLink("orrbit://settings/anything-else"), null);
    assert.deepEqual(parseOrrbitDeepLink("orrbit://unread"), {
      type: "open-unread",
    });
  });

  test("rejects invalid identifiers, route suffixes and unexpected parameters", () => {
    assert.equal(parseOrrbitDeepLink("orrbit://workspace/not-a-uuid"), null);
    assert.equal(parseOrrbitDeepLink(`orrbit://workspace/${workspaceId}/admin`), null);
    assert.equal(parseOrrbitDeepLink(`orrbit://user/${messageId}?next=javascript:alert(1)`), null);
    assert.equal(
      parseOrrbitDeepLink(
        "orrbit://invite/Invite_2026?instance=https%3A%2F%2Fa.example&instance=https%3A%2F%2Fb.example",
      ),
      null,
    );
    assert.equal(
      parseOrrbitDeepLink("orrbit://invite/Invite_2026?instance=http%3A%2F%2Fremote.example"),
      null,
    );
    assert.equal(
      parseOrrbitDeepLink(
        "orrbit://invite/Invite_2026?instance=https%3A%2F%2Forrbit.example#token",
      ),
      null,
    );
    assert.throws(() =>
      validateDeepLinkCommand({
        type: "open-user",
        userId: messageId,
        extra: "not allowed",
      }),
    );
  });

  test("finds a protocol argument without trusting other command-line values", () => {
    assert.deepEqual(
      findDeepLink(["--flag", "orrbit://invitation?token=ABCDEFGHIJKLMNOPQRSTUVWXYZ"]),
      { action: "invitation", token: "ABCDEFGHIJKLMNOPQRSTUVWXYZ" },
    );
  });
});
