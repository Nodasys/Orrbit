import type { ActivityState, DisplayPresenceStatus } from "@orrbit/shared";
import { redis } from "../lib/redis.js";

/**
 * Authoritative, Redis-backed lease & heartbeat presence tracking.
 *
 * Keys:
 *  - presence:status                      hash of userId -> effective display status
 *  - presence:activity                    hash of userId -> active | idle | disconnected
 *  - presence:active_users                set of userIds with at least one active session
 *  - presence:session:{userId}:{socketId} string session lease with 30-second TTL
 */

const STATUS_KEY = "presence:status";
const ACTIVITY_KEY = "presence:activity";
const ACTIVE_USERS_KEY = "presence:active_users";
export const SESSION_TTL_SECONDS = 30;

function sessionKey(userId: string, socketId: string): string {
  return `presence:session:${userId}:${socketId}`;
}

function userSessionPattern(userId: string): string {
  return `presence:session:${userId}:*`;
}

export async function getActiveSessionsForUser(userId: string): Promise<string[]> {
  return redis.keys(userSessionPattern(userId));
}

export async function registerSession(
  userId: string,
  socketId: string,
): Promise<{ wentOnline: boolean; activeSessionCount: number }> {
  const key = sessionKey(userId, socketId);
  const existingSessions = await getActiveSessionsForUser(userId);
  const wasOffline = existingSessions.length === 0;

  await redis.set(key, JSON.stringify({ userId, socketId, connectedAt: Date.now() }), "EX", SESSION_TTL_SECONDS);
  await redis.sadd(ACTIVE_USERS_KEY, userId);

  const updatedSessions = await getActiveSessionsForUser(userId);
  return {
    wentOnline: wasOffline,
    activeSessionCount: updatedSessions.length,
  };
}

export async function heartbeatSession(userId: string, socketId: string): Promise<boolean> {
  const key = sessionKey(userId, socketId);
  const refreshed = await redis.expire(key, SESSION_TTL_SECONDS);
  if (refreshed) {
    await redis.sadd(ACTIVE_USERS_KEY, userId);
  }
  return Boolean(refreshed);
}

export async function unregisterSession(
  userId: string,
  socketId: string,
): Promise<{ wentOffline: boolean; remainingSessions: number }> {
  const key = sessionKey(userId, socketId);
  await redis.del(key);

  const remaining = await getActiveSessionsForUser(userId);
  if (remaining.length === 0) {
    await redis.srem(ACTIVE_USERS_KEY, userId);
    await redis.hset(STATUS_KEY, userId, "offline");
    await redis.hset(ACTIVITY_KEY, userId, "disconnected");
    return { wentOffline: true, remainingSessions: 0 };
  }
  return { wentOffline: false, remainingSessions: remaining.length };
}

export async function sweepExpiredSessions(): Promise<string[]> {
  const activeUserIds = await redis.smembers(ACTIVE_USERS_KEY);
  const expiredUserIds: string[] = [];

  for (const userId of activeUserIds) {
    const sessionKeys = await getActiveSessionsForUser(userId);
    if (sessionKeys.length === 0) {
      await redis.srem(ACTIVE_USERS_KEY, userId);
      await redis.hset(STATUS_KEY, userId, "offline");
      await redis.hset(ACTIVITY_KEY, userId, "disconnected");
      expiredUserIds.push(userId);
    }
  }

  return expiredUserIds;
}

export async function setDisplayStatus(
  userId: string,
  status: DisplayPresenceStatus,
): Promise<void> {
  await redis.hset(STATUS_KEY, userId, status);
}

export async function getDisplayStatus(userId: string): Promise<DisplayPresenceStatus> {
  const status = await redis.hget(STATUS_KEY, userId);
  if (
    status === "online" ||
    status === "away" ||
    status === "do_not_disturb" ||
    status === "offline"
  ) {
    return status;
  }
  return "offline";
}

export async function getDisplayStatuses(
  userIds: string[],
): Promise<Record<string, DisplayPresenceStatus>> {
  if (userIds.length === 0) return {};
  const values = await redis.hmget(STATUS_KEY, ...userIds);
  const result: Record<string, DisplayPresenceStatus> = {};
  userIds.forEach((id, idx) => {
    const status = values[idx];
    result[id] =
      status === "online" ||
      status === "away" ||
      status === "do_not_disturb" ||
      status === "offline"
        ? status
        : "offline";
  });
  return result;
}

export async function setActivityState(userId: string, state: ActivityState): Promise<void> {
  await redis.hset(ACTIVITY_KEY, userId, state);
}

export async function getActivityState(userId: string): Promise<ActivityState> {
  const state = await redis.hget(ACTIVITY_KEY, userId);
  if (state === "active" || state === "idle" || state === "disconnected") {
    return state;
  }
  return "active";
}

export async function isConnected(userId: string): Promise<boolean> {
  const sessions = await getActiveSessionsForUser(userId);
  return sessions.length > 0;
}

/** Legacy helpers for backward compatibility */
export async function addConnection(userId: string): Promise<boolean> {
  const sessions = await getActiveSessionsForUser(userId);
  return sessions.length <= 1;
}

export async function removeConnection(userId: string): Promise<boolean> {
  const sessions = await getActiveSessionsForUser(userId);
  return sessions.length === 0;
}
