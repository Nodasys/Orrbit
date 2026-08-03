import { TooManyRequestsError } from "../../lib/errors.js";
import { redis } from "../../lib/redis.js";

const GLOBAL_HOURLY_CAP = 80;
const TRENDING_CACHE_SECONDS = 1800;
const SEARCH_CACHE_SECONDS = 900;
const CIRCUIT_FAILURE_THRESHOLD = 3;
const CIRCUIT_OPEN_SECONDS = 300;

type CircuitState = "closed" | "open" | "half_open";

const inFlight = new Map<string, Promise<unknown>>();
const memoryCounters = new Map<string, { count: number; expiresAt: number }>();

function memoryIncr(key: string, windowSeconds: number): number {
  const now = Date.now();
  const current = memoryCounters.get(key);
  if (!current || current.expiresAt <= now) {
    memoryCounters.set(key, { count: 1, expiresAt: now + windowSeconds * 1000 });
    return 1;
  }
  current.count += 1;
  return current.count;
}

async function incrementCounter(key: string, windowSeconds: number): Promise<number> {
  try {
    const count = await redis.incr(key);
    if (count === 1) await redis.expire(key, windowSeconds);
    return count;
  } catch {
    return memoryIncr(key, windowSeconds);
  }
}

export async function enforceGifUserRateLimit(
  workspaceId: string,
  userId: string,
  limit: number,
): Promise<void> {
  const count = await incrementCounter(`gif:rate:user:${workspaceId}:${userId}`, 60);
  if (count > limit) {
    throw new TooManyRequestsError("GIF search rate limit reached. Try again shortly.");
  }
}

export async function enforceGifWorkspaceHourlyCap(
  workspaceId: string,
  cap: number,
): Promise<void> {
  const count = await incrementCounter(`gif:rate:workspace-hour:${workspaceId}`, 3600);
  if (count > cap) {
    throw new TooManyRequestsError("Hourly provider limit reached for this workspace.");
  }
}

export async function enforceGifGlobalHourlyCap(): Promise<void> {
  const count = await incrementCounter("gif:rate:global-hour", 3600);
  if (count > GLOBAL_HOURLY_CAP) {
    throw new TooManyRequestsError("Hourly provider limit reached globally.");
  }
}

export async function enforceGifWorkspaceDailyCap(workspaceId: string, cap: number): Promise<void> {
  const count = await incrementCounter(`gif:rate:workspace-day:${workspaceId}`, 86400);
  if (count > cap) {
    throw new TooManyRequestsError("Daily provider limit reached for this workspace.");
  }
}

export async function readGifCache<T>(key: string): Promise<T | null> {
  try {
    const cached = await redis.get(key);
    return cached ? (JSON.parse(cached) as T) : null;
  } catch {
    return null;
  }
}

export async function writeGifCache(
  key: string,
  ttlSeconds: number,
  value: unknown,
): Promise<void> {
  try {
    await redis.setex(key, ttlSeconds, JSON.stringify(value));
  } catch {
    /* Redis optional for cache */
  }
}

export function trendingCacheKey(
  workspaceId: string,
  provider: string,
  safeSearch: string,
): string {
  return `gif:cache:trending:${workspaceId}:${provider}:${safeSearch}`;
}

export function searchCacheKey(
  workspaceId: string,
  provider: string,
  safeSearch: string,
  query: string,
  cursor?: string,
): string {
  return `gif:cache:search:${workspaceId}:${provider}:${safeSearch}:${query}:${cursor ?? ""}`;
}

export { SEARCH_CACHE_SECONDS, TRENDING_CACHE_SECONDS };

export async function getCircuitState(provider: string): Promise<CircuitState> {
  try {
    const state = await redis.get(`gif:circuit:${provider}:state`);
    return (state as CircuitState | null) ?? "closed";
  } catch {
    return "closed";
  }
}

export async function recordProviderFailure(provider: string): Promise<void> {
  try {
    const failures = await redis.incr(`gif:circuit:${provider}:failures`);
    if (failures === 1)
      await redis.expire(`gif:circuit:${provider}:failures`, CIRCUIT_OPEN_SECONDS);
    if (failures >= CIRCUIT_FAILURE_THRESHOLD) {
      await redis.setex(`gif:circuit:${provider}:state`, CIRCUIT_OPEN_SECONDS, "open");
    }
  } catch {
    /* ignore */
  }
}

export async function recordProviderSuccess(provider: string): Promise<void> {
  try {
    await redis.del(`gif:circuit:${provider}:failures`);
    await redis.set(`gif:circuit:${provider}:state`, "closed");
  } catch {
    /* ignore */
  }
}

export async function dedupeInFlight<T>(key: string, factory: () => Promise<T>): Promise<T> {
  const existing = inFlight.get(key);
  if (existing) return existing as Promise<T>;
  const promise = factory().finally(() => inFlight.delete(key));
  inFlight.set(key, promise);
  return promise;
}
