import assert from "node:assert/strict";
import test from "node:test";
import { DmRoomSubscriptions } from "./socket-subscriptions.js";

test("DM room intent survives reconnects and is removed on leave or logout", () => {
  const rooms = new DmRoomSubscriptions();
  assert.equal(rooms.join("first"), true);
  assert.equal(rooms.join("first"), false);
  assert.equal(rooms.join("second"), true);
  assert.deepEqual(rooms.list(), ["first", "second"]);

  assert.equal(rooms.leave("first"), true);
  assert.equal(rooms.leave("first"), false);
  assert.deepEqual(rooms.list(), ["second"]);

  rooms.clear();
  assert.deepEqual(rooms.list(), []);
});
