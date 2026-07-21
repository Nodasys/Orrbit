import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { directParticipantKey, DM_LIMITS } from "./dm.js";
import { dmPrivacySettingsSchema, createDmMessageSchema } from "../schemas/dm.js";

describe("dm participant key uniqueness", () => {
  test("is order-independent", () => {
    const a = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
    const b = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
    assert.equal(directParticipantKey(a, b), directParticipantKey(b, a));
    assert.match(directParticipantKey(a, b), /^[0-9a-f-]+:[0-9a-f-]+$/);
  });

  test("group member limit is finite", () => {
    assert.ok(DM_LIMITS.GROUP_MAX_MEMBERS >= 3);
    assert.ok(DM_LIMITS.GROUP_MAX_MEMBERS <= 50);
  });
});

describe("dm privacy schema", () => {
  test("defaults to shared_workspace requests and private email", () => {
    const parsed = dmPrivacySettingsSchema.parse({});
    assert.equal(parsed.whoCanMessageRequest, "shared_workspace");
    assert.equal(parsed.whoCanSeeEmail, "nobody");
    assert.equal(parsed.whoCanSeeJoinedAt, "shared_workspace");
    assert.equal(parsed.whoCanSeeBiography, "shared_workspace");
    assert.equal(parsed.sendReadReceipts, true);
    assert.equal(parsed.sendTypingIndicators, true);
  });
});

describe("dm message schema", () => {
  test("requires clientMessageId for idempotency", () => {
    assert.throws(() =>
      createDmMessageSchema.parse({ content: "hello" }),
    );
    const ok = createDmMessageSchema.parse({
      content: "hello",
      clientMessageId: "client-msg-12345678",
    });
    assert.equal(ok.content, "hello");
  });
});
