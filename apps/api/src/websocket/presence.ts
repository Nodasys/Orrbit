import type { ActivityState, DisplayPresenceStatus } from "@orrbit/shared";
import { randomUUID } from "node:crypto";
import { redis } from "../lib/redis.js";

/**
 * Canonical Redis presence model.
 *
 * Connectivity is owned by the API process that holds the live Socket.IO socket.
 * Renderer heartbeats are diagnostic/repair only — they must never be the sole lease renewal.
 *
 * Keys:
 *  - presence:session:{sessionId}           JSON lease with TTL (crash detection)
 *  - presence:user:{userId}:sessions        SET of sessionIds for the user
 *  - presence:status                        hash userId -> display status
 *  - presence:activity                      hash userId -> aggregated activity
 *  - presence:active_users                  SET of userIds with >=1 session
 *  - presence:revision:{userId}             integer monotonic revision
 */

const STATUS_KEY = "presence:status";
const ACTIVITY_KEY = "presence:activity";
const ACTIVE_USERS_KEY = "presence:active_users";

/** Crash-detection TTL. Renewed by the API while the socket is owned — not by renderer timers alone. */
export const SESSION_TTL_SECONDS = 30;
export const SERVER_LEASE_RENEW_INTERVAL_MS = 10_000;

export const API_INSTANCE_ID = process.env.ORRBIT_API_INSTANCE_ID?.trim() || randomUUID();

export interface PresenceSessionRecord {
  userId: string;
  sessionId: string;
  connectedAt: number;
  activityState: "active" | "idle";
  apiInstanceId: string;
}

interface OwnedSession {
  userId: string;
  sessionId: string;
}

/** Live sockets owned by this API process. Survives Redis restarts; lost on API crash. */
const ownedSessions = new Map<string, OwnedSession>();

function sessionKey(sessionId: string): string {
  return `presence:session:${sessionId}`;
}

function userSessionsKey(userId: string): string {
  return `presence:user:${userId}:sessions`;
}

function revisionKey(userId: string): string {
  return `presence:revision:${userId}`;
}

function parseSession(raw: string | null): PresenceSessionRecord | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<PresenceSessionRecord>;
    if (
      typeof parsed.userId !== "string" ||
      typeof parsed.sessionId !== "string" ||
      typeof parsed.connectedAt !== "number"
    ) {
      return null;
    }
    return {
      userId: parsed.userId,
      sessionId: parsed.sessionId,
      connectedAt: parsed.connectedAt,
      activityState: parsed.activityState === "idle" ? "idle" : "active",
      apiInstanceId: typeof parsed.apiInstanceId === "string" ? parsed.apiInstanceId : "unknown",
    };
  } catch {
    return null;
  }
}

export function trackOwnedSession(userId: string, sessionId: string): void {
  ownedSessions.set(sessionId, { userId, sessionId });
}

export function untrackOwnedSession(sessionId: string): void {
  ownedSessions.delete(sessionId);
}

export function listOwnedSessions(): OwnedSession[] {
  return [...ownedSessions.values()];
}

export function clearOwnedSessionsForTests(): void {
  ownedSessions.clear();
}

export async function nextPresenceRevision(userId: string): Promise<number> {
  return redis.incr(revisionKey(userId));
}

export async function getPresenceRevision(userId: string): Promise<number> {
  const value = await redis.get(revisionKey(userId));
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

export async function getActiveSessionIdsForUser(userId: string): Promise<string[]> {
  return redis.smembers(userSessionsKey(userId));
}

/** @deprecated Prefer getActiveSessionIdsForUser — kept for older call sites. */
export async function getActiveSessionsForUser(userId: string): Promise<string[]> {
  const ids = await getActiveSessionIdsForUser(userId);
  return ids.map(sessionKey);
}

async function writeSession(record: PresenceSessionRecord): Promise<void> {
  await redis
    .multi()
    .set(sessionKey(record.sessionId), JSON.stringify(record), "EX", SESSION_TTL_SECONDS)
    .sadd(userSessionsKey(record.userId), record.sessionId)
    .sadd(ACTIVE_USERS_KEY, record.userId)
    .exec();
}

/**
 * Register or re-create a live session lease.
 * Idempotent for the same sessionId. Safe after Redis restart while the socket is still owned.
 */
export async function registerSession(
  userId: string,
  sessionId: string,
  activityState: "active" | "idle" = "active",
): Promise<{ wentOnline: boolean; activeSessionCount: number }> {
  const existingIds = await getActiveSessionIdsForUser(userId);
  const wasOffline = existingIds.length === 0;
  const previous = parseSession(await redis.get(sessionKey(sessionId)));

  await writeSession({
    userId,
    sessionId,
    connectedAt: previous?.connectedAt ?? Date.now(),
    activityState: previous?.activityState ?? activityState,
    apiInstanceId: API_INSTANCE_ID,
  });
  trackOwnedSession(userId, sessionId);

  const activeSessionCount = await redis.scard(userSessionsKey(userId));
  return { wentOnline: wasOffline, activeSessionCount };
}

/**
 * Renew a session lease. Always recreates the key (SET EX) so a healthy owned socket
 * recovers after Redis TTL expiry or Redis restart — unlike EXPIRE-only heartbeats.
 */
export async function renewSession(
  userId: string,
  sessionId: string,
): Promise<{ renewed: boolean; repaired: boolean }> {
  const key = sessionKey(sessionId);
  const existing = parseSession(await redis.get(key));
  const repaired = !existing;
  await writeSession({
    userId,
    sessionId,
    connectedAt: existing?.connectedAt ?? Date.now(),
    activityState: existing?.activityState ?? "active",
    apiInstanceId: API_INSTANCE_ID,
  });
  trackOwnedSession(userId, sessionId);
  return { renewed: true, repaired };
}

/** Client heartbeat path — must repair missing leases, not only EXPIRE. */
export async function heartbeatSession(userId: string, sessionId: string): Promise<boolean> {
  const result = await renewSession(userId, sessionId);
  return result.renewed;
}

export async function unregisterSession(
  userId: string,
  sessionId: string,
): Promise<{ wentOffline: boolean; remainingSessions: number }> {
  untrackOwnedSession(sessionId);
  await redis.multi().del(sessionKey(sessionId)).srem(userSessionsKey(userId), sessionId).exec();

  // Drop orphaned session ids whose lease keys already expired.
  const remainingIds = await getActiveSessionIdsForUser(userId);
  if (remainingIds.length > 0) {
    const pipeline = redis.pipeline();
    for (const id of remainingIds) pipeline.exists(sessionKey(id));
    const existsResults = await pipeline.exec();
    const stale: string[] = [];
    remainingIds.forEach((id, index) => {
      const exists = existsResults?.[index]?.[1] === 1;
      if (!exists) stale.push(id);
    });
    if (stale.length > 0) {
      await redis.srem(userSessionsKey(userId), ...stale);
    }
  }

  const remainingSessions = await redis.scard(userSessionsKey(userId));
  if (remainingSessions === 0) {
    await redis
      .multi()
      .srem(ACTIVE_USERS_KEY, userId)
      .hset(STATUS_KEY, userId, "offline")
      .hset(ACTIVITY_KEY, userId, "disconnected")
      .exec();
    return { wentOffline: true, remainingSessions: 0 };
  }
  return { wentOffline: false, remainingSessions };
}

/** Renew every session this API process still owns. Recovers Redis restarts without Ctrl+R. */
export async function renewOwnedSessions(): Promise<{ renewed: number; repaired: number }> {
  let renewed = 0;
  let repaired = 0;
  for (const session of listOwnedSessions()) {
    const result = await renewSession(session.userId, session.sessionId);
    renewed += 1;
    if (result.repaired) repaired += 1;
  }
  return { renewed, repaired };
}

/**
 * Mark users offline when their session index is empty (API crash / network loss).
 * Does not use Redis KEYS.
 */
export async function sweepExpiredSessions(): Promise<string[]> {
  const activeUserIds = await redis.smembers(ACTIVE_USERS_KEY);
  const expiredUserIds: string[] = [];

  for (const userId of activeUserIds) {
    const sessionIds = await getActiveSessionIdsForUser(userId);
    if (sessionIds.length === 0) {
      await redis
        .multi()
        .srem(ACTIVE_USERS_KEY, userId)
        .hset(STATUS_KEY, userId, "offline")
        .hset(ACTIVITY_KEY, userId, "disconnected")
        .exec();
      expiredUserIds.push(userId);
      continue;
    }

    const pipeline = redis.pipeline();
    for (const id of sessionIds) pipeline.exists(sessionKey(id));
    const existsResults = await pipeline.exec();
    const live: string[] = [];
    const stale: string[] = [];
    sessionIds.forEach((id, index) => {
      if (existsResults?.[index]?.[1] === 1) live.push(id);
      else stale.push(id);
    });
    if (stale.length > 0) {
      await redis.srem(userSessionsKey(userId), ...stale);
    }
    if (live.length === 0) {
      await redis
        .multi()
        .srem(ACTIVE_USERS_KEY, userId)
        .hset(STATUS_KEY, userId, "offline")
        .hset(ACTIVITY_KEY, userId, "disconnected")
        .del(userSessionsKey(userId))
        .exec();
      expiredUserIds.push(userId);
    }
  }

  return expiredUserIds;
}

export async function setSessionActivity(
  userId: string,
  sessionId: string,
  activityState: "active" | "idle",
): Promise<ActivityState> {
  const existing = parseSession(await redis.get(sessionKey(sessionId)));
  if (!existing || existing.userId !== userId) {
    // Repair missing lease for a still-owned socket, then apply activity.
    await renewSession(userId, sessionId);
  }
  const current = parseSession(await redis.get(sessionKey(sessionId)));
  await writeSession({
    userId,
    sessionId,
    connectedAt: current?.connectedAt ?? Date.now(),
    activityState,
    apiInstanceId: API_INSTANCE_ID,
  });
  return aggregateActivityState(userId);
}

export async function aggregateActivityState(userId: string): Promise<ActivityState> {
  const sessionIds = await getActiveSessionIdsForUser(userId);
  if (sessionIds.length === 0) {
    await redis.hset(ACTIVITY_KEY, userId, "disconnected");
    return "disconnected";
  }
  const pipeline = redis.pipeline();
  for (const id of sessionIds) pipeline.get(sessionKey(id));
  const results = await pipeline.exec();
  let anyActive = false;
  let anyLive = false;
  for (const entry of results ?? []) {
    const record = parseSession(typeof entry?.[1] === "string" ? entry[1] : null);
    if (!record) continue;
    anyLive = true;
    if (record.activityState === "active") anyActive = true;
  }
  const aggregated: ActivityState = !anyLive ? "disconnected" : anyActive ? "active" : "idle";
  await redis.hset(ACTIVITY_KEY, userId, aggregated);
  return aggregated;
}

export async function setDisplayStatus(
  userId: string,
  status: DisplayPresenceStatus,
): Promise<void> {
  await redis.hset(STATUS_KEY, userId, status);
}

export async function getDisplayStatus(userId: string): Promise<DisplayPresenceStatus> {
  const active = await isConnected(userId);
  if (!active) return "offline";
  const status = await redis.hget(STATUS_KEY, userId);
  if (status === "online" || status === "away" || status === "do_not_disturb") {
    return status;
  }
  return "online";
}

/** Batch presence snapshot — no KEYS, one pipeline for connectivity + one HMGET for status. */
export async function getDisplayStatuses(
  userIds: string[],
): Promise<Record<string, DisplayPresenceStatus>> {
  if (userIds.length === 0) return {};
  const unique = [...new Set(userIds)];
  const connectivity = redis.pipeline();
  for (const id of unique) connectivity.scard(userSessionsKey(id));
  const [cardResults, statuses] = await Promise.all([
    connectivity.exec(),
    redis.hmget(STATUS_KEY, ...unique),
  ]);

  const result: Record<string, DisplayPresenceStatus> = {};
  unique.forEach((id, index) => {
    const connected = Number(cardResults?.[index]?.[1] ?? 0) > 0;
    if (!connected) {
      result[id] = "offline";
      return;
    }
    const status = statuses[index];
    result[id] =
      status === "online" || status === "away" || status === "do_not_disturb" ? status : "online";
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
  const count = await redis.scard(userSessionsKey(userId));
  if (count <= 0) return false;
  // Cheap confirmation: if the index has members, trust it; sweep cleans orphans.
  return true;
}

/** Legacy helpers */
export async function addConnection(userId: string): Promise<boolean> {
  const count = await redis.scard(userSessionsKey(userId));
  return count <= 1;
}

export async function removeConnection(userId: string): Promise<boolean> {
  const count = await redis.scard(userSessionsKey(userId));
  return count === 0;
}
