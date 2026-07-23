import { redis } from "./redis.js";
import { TooManyRequestsError } from "./errors.js";

export async function enforceRateLimit(
  key: string,
  limit: number,
  windowSeconds: number,
  code = "TOO_MANY_REQUESTS",
): Promise<void> {
  if (process.env.NODE_ENV === "test" || process.env.ORRBIT_DISABLE_RATE_LIMIT === "1") return;

  const count = await redis.incr(key);
  if (count === 1) {
    await redis.expire(key, windowSeconds);
  }
  if (count > limit) {
    const retryAfter = await redis.ttl(key);
    throw new TooManyRequestsError(
      `Too many attempts. Try again in ${Math.max(retryAfter, 1)} seconds.`,
      code,
    );
  }
}

export function rateLimitKey(prefix: string, identifier: string): string {
  return `rate:${prefix}:${identifier}`;
}
