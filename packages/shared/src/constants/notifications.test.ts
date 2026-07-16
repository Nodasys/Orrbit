import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  formatImportantBadgeCount,
  pickHighestPriorityType,
} from "./notifications.js";

describe("notification badge helpers", () => {
  test("ordinary unread has no numeric label", () => {
    assert.equal(formatImportantBadgeCount(0), null);
  });

  test("important counts format with 99+", () => {
    assert.equal(formatImportantBadgeCount(1), "1");
    assert.equal(formatImportantBadgeCount(99), "99");
    assert.equal(formatImportantBadgeCount(100), "99+");
  });

  test("dedup precedence prefers personal mention over reply", () => {
    assert.equal(
      pickHighestPriorityType(["MESSAGE_REPLY", "PERSONAL_MENTION", "CHANNEL_MESSAGE"]),
      "PERSONAL_MENTION",
    );
  });
});
