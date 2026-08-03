import { ServiceUnavailableError, TooManyRequestsError } from "./errors.js";
import { increment } from "./metrics.js";
import { redis } from "./redis.js";

export const RATE_LIMIT_INCREMENT_LUA = `
local count = redis.call("INCRBY", KEYS[1], ARGV[1])
if count == tonumber(ARGV[1]) then redis.call("EXPIRE", KEYS[1], ARGV[2]) end
return {count, redis.call("TTL", KEYS[1])}
`;

export async function enforceRateLimit(
  key: string,
  limit: number,
  windowSeconds: number,
  code = "TOO_MANY_REQUESTS",
  weight = 1,
): Promise<void> {
  if (process.env.NODE_ENV === "test" || process.env.ORRBIT_DISABLE_RATE_LIMIT === "1") return;
  try {
    const result = (await redis.eval(
      RATE_LIMIT_INCREMENT_LUA,
      1,
      key,
      Math.max(1, Math.floor(weight)),
      windowSeconds,
    )) as [number, number];
    const count = Number(result[0]);
    const retryAfterSeconds = Math.max(Number(result[1]), 1);
    if (count > limit) {
      increment("orrbit_rate_limit_rejections_total", { reason: code });
      throw new TooManyRequestsError(
        `Too many attempts. Try again in ${retryAfterSeconds} seconds.`,
        code,
        { retryAfterSeconds },
      );
    }
  } catch (error) {
    if (error instanceof TooManyRequestsError) throw error;
    increment("orrbit_rate_limit_fail_closed_total");
    throw new ServiceUnavailableError(
      "Abuse protection is temporarily unavailable. Try again shortly.",
      "ABUSE_PROTECTION_UNAVAILABLE",
      { retryAfterSeconds: 5 },
    );
  }
}

export async function enforceDualRateLimit(
  key: string,
  burst: { limit: number; windowSeconds: number },
  sustained: { limit: number; windowSeconds: number },
  code = "TOO_MANY_REQUESTS",
  weight = 1,
): Promise<void> {
  await enforceRateLimit(`${key}:burst`, burst.limit, burst.windowSeconds, code, weight);
  await enforceRateLimit(
    `${key}:sustained`,
    sustained.limit,
    sustained.windowSeconds,
    code,
    weight,
  );
}

export function rateLimitKey(prefix: string, identifier: string): string {
  return `rate:${prefix}:${identifier}`;
}
