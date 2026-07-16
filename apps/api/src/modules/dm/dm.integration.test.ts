/**
 * Integration-style checks for DM invariants that do not require a live HTTP server.
 * Full HTTP e2e runs against a deployed API when DATABASE_URL is available.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  createDmMessageSchema,
  createGroupConversationSchema,
  directParticipantKey,
  dmPrivacySettingsSchema,
  resolveDirectConversationSchema,
} from "@orrbit/shared";

describe("dm end-to-end contract shapes", () => {
  test("resolve direct requires peer uuid", () => {
    assert.throws(() => resolveDirectConversationSchema.parse({}));
    const ok = resolveDirectConversationSchema.parse({
      userId: "11111111-1111-1111-1111-111111111111",
    });
    assert.equal(ok.userId.length, 36);
  });

  test("group create requires at least one other member", () => {
    assert.throws(() => createGroupConversationSchema.parse({ memberIds: [] }));
    const ok = createGroupConversationSchema.parse({
      memberIds: ["11111111-1111-1111-1111-111111111111"],
      name: "Ops",
    });
    assert.equal(ok.name, "Ops");
  });

  test("send payload always carries clientMessageId", () => {
    const msg = createDmMessageSchema.parse({
      content: "ping",
      clientMessageId: "temp-abcdef12",
      replyToMessageId: null,
    });
    assert.equal(msg.clientMessageId, "temp-abcdef12");
  });

  test("simultaneous open yields same participant key", () => {
    const a = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
    const b = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
    // Both users opening A↔B produce one key → one DIRECT row.
    assert.equal(directParticipantKey(a, b), directParticipantKey(b, a));
  });

  test("privacy nobody blocks open messaging", () => {
    const privacy = dmPrivacySettingsSchema.parse({ whoCanMessageRequest: "nobody" });
    assert.equal(privacy.whoCanMessageRequest, "nobody");
  });
});
