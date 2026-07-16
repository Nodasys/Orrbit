import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  DM_LIMITS,
  excerptForSnapshot,
  forwardDmMessagesSchema,
  redactSpoilers,
} from "@orrbit/shared";
import { snapshotExcerptFromContent } from "./dm-mapper.js";

describe("dm advanced messaging helpers", () => {
  test("quote snapshot redacts spoilers", () => {
    const excerpt = snapshotExcerptFromContent("hello ||secret|| world", 280);
    assert.equal(excerpt, "hello [spoiler] world");
    assert.ok(!excerpt.includes("secret"));
  });

  test("forward schema enforces multi-select limit", () => {
    const tooMany = Array.from({ length: DM_LIMITS.MULTI_SELECT_LIMIT + 1 }, () =>
      crypto.randomUUID(),
    );
    assert.throws(() =>
      forwardDmMessagesSchema.parse({
        messageIds: tooMany,
        destinationConversationIds: [crypto.randomUUID()],
      }),
    );
  });

  test("excerptForSnapshot truncates", () => {
    const long = "a".repeat(400);
    const excerpt = excerptForSnapshot(long, 50);
    assert.ok(excerpt.length <= 50);
  });

  test("redactSpoilers used for notification-safe text", () => {
    assert.equal(redactSpoilers("x ||y|| z"), "x [spoiler] z");
  });
});
