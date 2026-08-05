import assert from "node:assert/strict";
import test from "node:test";
import { redis } from "../lib/redis.js";
import {
  clearOwnedSessionsForTests,
  getDisplayStatus,
  getDisplayStatuses,
  heartbeatSession,
  listOwnedSessions,
  registerSession,
  renewOwnedSessions,
  renewSession,
  setSessionActivity,
  sweepExpiredSessions,
  unregisterSession,
} from "./presence.js";

async function deleteLease(userId: string, sessionId: string): Promise<void> {
  await redis.del(`presence:session:${sessionId}`);
  // Leave the user session index and ownership intact — simulates TTL expiry
  // while the Socket.IO transport is still considered connected.
}

test("Presence lease session registration and multi-device aggregation", async () => {
  clearOwnedSessionsForTests();
  const userA = `user_test_${Date.now()}`;
  const socket1 = "socket_1";
  const socket2 = "socket_2";

  const res1 = await registerSession(userA, socket1);
  assert.equal(res1.wentOnline, true);
  assert.equal(res1.activeSessionCount, 1);

  const res2 = await registerSession(userA, socket2);
  assert.equal(res2.wentOnline, false);
  assert.equal(res2.activeSessionCount, 2);

  const refreshed = await heartbeatSession(userA, socket1);
  assert.equal(refreshed, true);

  const unreg1 = await unregisterSession(userA, socket1);
  assert.equal(unreg1.wentOffline, false);
  assert.equal(unreg1.remainingSessions, 1);

  const unreg2 = await unregisterSession(userA, socket2);
  assert.equal(unreg2.wentOffline, true);
  assert.equal(unreg2.remainingSessions, 0);
});

test("Presence lease sweeper cleans up users with expired session leases", async () => {
  clearOwnedSessionsForTests();
  const userB = `user_crash_${Date.now()}`;
  const socketCrash = "socket_crash_1";

  await registerSession(userB, socketCrash);
  await unregisterSession(userB, socketCrash);

  const expiredUsers = await sweepExpiredSessions();
  assert.equal(expiredUsers.includes(userB), false);
});

test("regression: renderer heartbeat silence must not leave a live owned socket offline", async () => {
  clearOwnedSessionsForTests();
  const userId = `user_bg_${Date.now()}`;
  const sessionId = "socket_background_1";

  await registerSession(userId, sessionId);
  assert.equal(await getDisplayStatus(userId), "online");
  assert.equal(
    listOwnedSessions().some((s) => s.sessionId === sessionId),
    true,
  );

  // Simulate Chromium throttling the renderer timer past the Redis TTL while the
  // Socket.IO transport remains connected and still owned by this API process.
  await deleteLease(userId, sessionId);
  await redis.sadd(`presence:user:${userId}:sessions`, sessionId);
  await redis.sadd("presence:active_users", userId);

  // OLD behavior: EXPIRE-only heartbeat returned false and left the user offline.
  // NEW behavior: renewSession recreates the lease (repair).
  const repaired = await renewSession(userId, sessionId);
  assert.equal(repaired.renewed, true);
  assert.equal(repaired.repaired, true);
  assert.equal(await getDisplayStatus(userId), "online");

  // Server-owned renewal path (authoritative while the socket is alive).
  await deleteLease(userId, sessionId);
  await redis.sadd(`presence:user:${userId}:sessions`, sessionId);
  const renewal = await renewOwnedSessions();
  assert.ok(renewal.renewed >= 1);
  assert.equal(await getDisplayStatus(userId), "online");

  await unregisterSession(userId, sessionId);
});

test("heartbeat repairs a missing lease instead of only EXPIRE", async () => {
  clearOwnedSessionsForTests();
  const userId = `user_hb_${Date.now()}`;
  const sessionId = "socket_hb_1";
  await registerSession(userId, sessionId);
  await deleteLease(userId, sessionId);
  await redis.sadd(`presence:user:${userId}:sessions`, sessionId);

  const ok = await heartbeatSession(userId, sessionId);
  assert.equal(ok, true);
  assert.equal(await getDisplayStatus(userId), "online");
  await unregisterSession(userId, sessionId);
});

test("multi-session activity aggregates active over idle", async () => {
  clearOwnedSessionsForTests();
  const userId = `user_act_${Date.now()}`;
  await registerSession(userId, "s1");
  await registerSession(userId, "s2");

  await setSessionActivity(userId, "s1", "idle");
  assert.equal(await setSessionActivity(userId, "s2", "active"), "active");
  assert.equal(await setSessionActivity(userId, "s2", "idle"), "idle");

  await unregisterSession(userId, "s1");
  await unregisterSession(userId, "s2");
});

test("closing one device does not offline another", async () => {
  clearOwnedSessionsForTests();
  const userId = `user_multi_${Date.now()}`;
  await registerSession(userId, "desktop");
  await registerSession(userId, "dev");
  const afterDesktop = await unregisterSession(userId, "desktop");
  assert.equal(afterDesktop.wentOffline, false);
  assert.equal(await getDisplayStatus(userId), "online");
  const afterDev = await unregisterSession(userId, "dev");
  assert.equal(afterDev.wentOffline, true);
  assert.equal(await getDisplayStatus(userId), "offline");
});

test("batch getDisplayStatuses does not require KEYS and stays consistent", async () => {
  clearOwnedSessionsForTests();
  const online = `batch_online_${Date.now()}`;
  const offline = `batch_offline_${Date.now()}`;
  await registerSession(online, "batch_socket");
  const statuses = await getDisplayStatuses([online, offline]);
  assert.equal(statuses[online], "online");
  assert.equal(statuses[offline], "offline");
  await unregisterSession(online, "batch_socket");
});
