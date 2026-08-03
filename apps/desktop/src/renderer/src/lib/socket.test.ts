import assert from "node:assert/strict";
import test from "node:test";
import { canReuseSocket } from "./socket.js";
import { DmRoomSubscriptions } from "./socket-subscriptions.js";

test("reuses an in-flight or connected socket for the same session token", () => {
  assert.equal(canReuseSocket("token", "connecting", "token"), true);
  assert.equal(canReuseSocket("token", "connected", "token"), true);
  assert.equal(canReuseSocket("token", "error", "token"), false);
  assert.equal(canReuseSocket("old", "connected", "new"), false);
});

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
