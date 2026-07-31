import assert from "node:assert/strict";
import test from "node:test";
import { visibleDmPresence } from "./dm-presence.js";

test("DM presence distinguishes hidden status and maps invisible to offline", () => {
  assert.equal(visibleDmPresence(null), null);
  assert.equal(visibleDmPresence("unknown"), null);
  assert.equal(visibleDmPresence("invisible"), "offline");
  assert.equal(visibleDmPresence("online"), "online");
  assert.equal(visibleDmPresence("do_not_disturb"), "do_not_disturb");
});
