import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  LIMITS,
  excerptForSnapshot,
  forwardChannelMessagesSchema,
  messageSendPayloadSchema,
  redactSpoilers,
} from "@orrbit/shared";

describe("channel advanced messaging helpers", () => {
  test("redactSpoilers for channel previews", () => {
    assert.equal(redactSpoilers("hello ||secret|| world"), "hello [spoiler] world");
  });

  test("excerptForSnapshot truncates quote snapshots", () => {
    const long = "a".repeat(400);
    const excerpt = excerptForSnapshot(long, LIMITS.MESSAGE_QUOTE_EXCERPT_MAX);
    assert.ok(excerpt.length <= LIMITS.MESSAGE_QUOTE_EXCERPT_MAX);
  });

  test("forward schema enforces multi-select limit", () => {
    const tooMany = Array.from({ length: LIMITS.MESSAGE_MULTI_SELECT_LIMIT + 1 }, () =>
      crypto.randomUUID(),
    );
    assert.throws(() =>
      forwardChannelMessagesSchema.parse({
        messageIds: tooMany,
        destinationChannelIds: [crypto.randomUUID()],
      }),
    );
  });

  test("forward schema requires same-shape destination channels", () => {
    const parsed = forwardChannelMessagesSchema.parse({
      messageIds: [crypto.randomUUID()],
      destinationChannelIds: [crypto.randomUUID()],
      withAttribution: true,
    });
    assert.equal(parsed.withAttribution, true);
  });

  test("socket send payload accepts quotes and attachment spoilers", () => {
    const parsed = messageSendPayloadSchema.parse({
      channelId: crypto.randomUUID(),
      content: "hi ||x||",
      quotedMessageIds: [crypto.randomUUID()],
      attachmentIds: [crypto.randomUUID()],
      attachmentSpoilers: [true],
    });
    assert.equal(parsed.attachmentSpoilers?.[0], true);
    assert.equal(parsed.quotedMessageIds.length, 1);
  });

  test("quote id list capped by schema", () => {
    const tooMany = Array.from({ length: LIMITS.MESSAGE_MAX_QUOTATIONS + 1 }, () =>
      crypto.randomUUID(),
    );
    assert.throws(() =>
      messageSendPayloadSchema.parse({
        channelId: crypto.randomUUID(),
        content: "x",
        quotedMessageIds: tooMany,
      }),
    );
  });
});
