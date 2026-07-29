import { Redis } from "ioredis";
import { env } from "../config/env.js";

/**
 * Shared Redis connection used for presence and other ephemeral realtime state.
 * A separate duplicated connection should be used for pub/sub subscribers.
 */
export const redis = new Redis(env.REDIS_URL, {
  maxRetriesPerRequest: 1,
  connectTimeout: 2_000,
  commandTimeout: 2_000,
  lazyConnect: false,
});

let disconnecting: Promise<void> | null = null;

redis.on("error", (err) => {
  // Avoid crashing on transient Redis issues; log and let ioredis reconnect.
  console.error("[redis] connection error:", err.message);
});

export async function disconnectRedis(): Promise<void> {
  if (redis.status === "end") return;
  disconnecting ??= redis.quit().then(() => undefined);
  await disconnecting;
}
