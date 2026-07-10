import type { ActivityState, DisplayPresenceStatus } from "@orrbit/shared";
import { redis } from "../lib/redis.js";

/**
 * Redis-backed presence tracking.
 *  - presence:status         hash of userId -> effective display status
 *  - presence:activity       hash of userId -> active | idle
 *  - presence:conn:{userId}  connection counter (supports multiple devices)
 */

const STATUS_KEY = "presence:status";
const ACTIVITY_KEY = "presence:activity";
const connKey = (userId: string) => `presence:conn:${userId}`;

export async function addConnection(userId: string): Promise<boolean> {
  const count = await redis.incr(connKey(userId));
  return count === 1;
}

export async function removeConnection(userId: string): Promise<boolean> {
  const count = await redis.decr(connKey(userId));
  if (count <= 0) {
    await redis.del(connKey(userId));
    await redis.hset(STATUS_KEY, userId, "offline");
    await redis.hset(ACTIVITY_KEY, userId, "disconnected");
    return true;
  }
  return false;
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
  const count = await redis.get(connKey(userId));
  return Number(count) > 0;
}
