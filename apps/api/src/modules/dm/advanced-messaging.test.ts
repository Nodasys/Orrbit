import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  DM_LIMITS,
  excerptForSnapshot,
  forwardDmMessagesSchema,
  redactSpoilers,
} from "@orrbit/shared";
import { snapshotExcerptFromContent, toDmUserSummary } from "./dm-mapper.js";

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

  test("DM summaries hide presence unless the privacy resolver allows it", () => {
    const user = {
      id: crypto.randomUUID(),
      username: "privacy_test",
      displayName: "Privacy Test",
      avatarUrl: null,
      customStatus: "private status",
      presenceStatus: "online",
    };
    assert.deepEqual(
      {
        presenceStatus: toDmUserSummary(user).presenceStatus,
        customStatus: toDmUserSummary(user).customStatus,
      },
      { presenceStatus: null, customStatus: null },
    );
    assert.equal(toDmUserSummary(user, null, true).presenceStatus, "online");
  });
});
