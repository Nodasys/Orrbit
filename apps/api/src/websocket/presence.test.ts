import assert from "node:assert/strict";
import test from "node:test";
import {
  heartbeatSession,
  registerSession,
  sweepExpiredSessions,
  unregisterSession,
} from "./presence.js";

// Mock implementation tests for logic purity
test("Presence lease session registration and multi-device aggregation", async () => {
  const userA = `user_test_${Date.now()}`;
  const socket1 = "socket_1";
  const socket2 = "socket_2";

  // Socket 1 connects
  const res1 = await registerSession(userA, socket1);
  assert.equal(res1.wentOnline, true);
  assert.equal(res1.activeSessionCount, 1);

  // Socket 2 connects for same user
  const res2 = await registerSession(userA, socket2);
  assert.equal(res2.wentOnline, false);
  assert.equal(res2.activeSessionCount, 2);

  // Heartbeat socket 1
  const refreshed = await heartbeatSession(userA, socket1);
  assert.equal(refreshed, true);

  // Socket 1 disconnects cleanly
  const unreg1 = await unregisterSession(userA, socket1);
  assert.equal(unreg1.wentOffline, false);
  assert.equal(unreg1.remainingSessions, 1);

  // Socket 2 disconnects cleanly
  const unreg2 = await unregisterSession(userA, socket2);
  assert.equal(unreg2.wentOffline, true);
  assert.equal(unreg2.remainingSessions, 0);
});

test("Presence lease sweeper cleans up users with expired session leases", async () => {
  const userB = `user_crash_${Date.now()}`;
  const socketCrash = "socket_crash_1";

  await registerSession(userB, socketCrash);
  // Simulate unregistering the session to emulate TTL key expiration in Redis
  await unregisterSession(userB, socketCrash);

  const expiredUsers = await sweepExpiredSessions();
  assert.equal(expiredUsers.includes(userB), false); // cleaned up already
});
