import type { PresenceStatus } from "@orrbit/shared";
import { redis } from "../lib/redis.js";

/**
 * Redis-backed presence tracking.
 *  - presence:status         hash of userId -> status
 *  - presence:conn:{userId}  connection counter (supports multiple devices)
 *
 * A user is considered online while they hold at least one live socket.
 */

const STATUS_KEY = "presence:status";
const connKey = (userId: string) => `presence:conn:${userId}`;

/** Register a new socket connection for a user. Returns true on first connect. */
export async function addConnection(userId: string): Promise<boolean> {
  const count = await redis.incr(connKey(userId));
  await redis.hset(STATUS_KEY, userId, "online");
  return count === 1;
}

/** Remove a socket connection. Returns true when the user goes fully offline. */
export async function removeConnection(userId: string): Promise<boolean> {
  const count = await redis.decr(connKey(userId));
  if (count <= 0) {
    await redis.del(connKey(userId));
    await redis.hset(STATUS_KEY, userId, "offline");
    return true;
  }
  return false;
}

/** Update the presence status (e.g. away) while remaining connected. */
export async function setStatus(userId: string, status: PresenceStatus): Promise<void> {
  await redis.hset(STATUS_KEY, userId, status);
}

export async function getStatus(userId: string): Promise<PresenceStatus> {
  const status = await redis.hget(STATUS_KEY, userId);
  return (status as PresenceStatus | null) ?? "offline";
}

/** Bulk fetch statuses for a set of users. */
export async function getStatuses(
  userIds: string[],
): Promise<Record<string, PresenceStatus>> {
  if (userIds.length === 0) return {};
  const values = await redis.hmget(STATUS_KEY, ...userIds);
  const result: Record<string, PresenceStatus> = {};
  userIds.forEach((id, idx) => {
    result[id] = (values[idx] as PresenceStatus | null) ?? "offline";
  });
  return result;
}
