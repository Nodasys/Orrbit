import assert from "node:assert/strict";
import { test } from "node:test";
import { rememberStableNotification } from "./desktop-notification-core.js";

test("native notifications are deduplicated and the identity cache stays bounded", () => {
  const ids = new Set<string>();
  assert.equal(rememberStableNotification(ids, "a", 2), true);
  assert.equal(rememberStableNotification(ids, "a", 2), false);
  assert.equal(rememberStableNotification(ids, "b", 2), true);
  assert.equal(rememberStableNotification(ids, "c", 2), true);
  assert.deepEqual([...ids], ["b", "c"]);
});

