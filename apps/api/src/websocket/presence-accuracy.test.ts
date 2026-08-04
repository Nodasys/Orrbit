import assert from "node:assert/strict";
import test from "node:test";
import * as redisPresence from "./presence.js";
import { redis } from "../lib/redis.js";

test("presence accuracy: offline users with 0 sessions always return offline", async () => {
  const testUserId = "presence-test-user-" + Date.now();

  // 1. Initially 0 sessions
  const status1 = await redisPresence.getDisplayStatus(testUserId);
  assert.equal(status1, "offline");

  const statuses1 = await redisPresence.getDisplayStatuses([testUserId]);
  assert.equal(statuses1[testUserId], "offline");

  // 2. Register session
  const socketId = "socket-123";
  await redisPresence.registerSession(testUserId, socketId);
  await redisPresence.setDisplayStatus(testUserId, "online");

  const status2 = await redisPresence.getDisplayStatus(testUserId);
  assert.equal(status2, "online");

  // 3. Unregister session
  await redisPresence.unregisterSession(testUserId, socketId);

  const status3 = await redisPresence.getDisplayStatus(testUserId);
  assert.equal(status3, "offline");

  const statuses3 = await redisPresence.getDisplayStatuses([testUserId]);
  assert.equal(statuses3[testUserId], "offline");
});
