import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { ServiceUnavailableError, TooManyRequestsError } from "./errors.js";
import {
  enforceRateLimit,
  RATE_LIMIT_INCREMENT_LUA,
  rateLimitKey,
} from "./rate-limit.js";
import { disconnectRedis, redis } from "./redis.js";

const prefix = rateLimitKey("test-multiprocess", `${process.pid}:${Date.now()}`);

before(async () => {
  await redis.ping();
});

after(async () => {
  await redis.del(`${prefix}:atomic`);
  await disconnectRedis();
});

describe("Redis rate limiting", () => {
  it("is atomic across independent Redis clients", async () => {
    const first = redis.duplicate();
    const second = redis.duplicate();
    try {
      const results = await Promise.all(
        Array.from({ length: 100 }, (_, index) =>
          (index % 2 ? first : second).eval(
            RATE_LIMIT_INCREMENT_LUA,
            1,
            `${prefix}:atomic`,
            1,
            60,
          ),
        ),
      );
      const counts = results.map((result) => Number((result as [number, number])[0]));
      assert.equal(new Set(counts).size, 100);
      assert.equal(Math.max(...counts), 100);
      assert.ok((await redis.ttl(`${prefix}:atomic`)) > 0);
    } finally {
      await first.quit();
      await second.quit();
    }
  });

  it("rejects over-limit calls with retry metadata", async () => {
    const key = `${prefix}:wrapper`;
    await redis.del(key);
    await enforceRateLimit(key, 1, 60);
    await assert.rejects(
      () => enforceRateLimit(key, 1, 60),
      (error: unknown) =>
        error instanceof TooManyRequestsError &&
        typeof (error.details as { retryAfterSeconds?: unknown })?.retryAfterSeconds === "number",
    );
  });

  it("fails closed when Redis is unavailable", async () => {
    const original = redis.eval;
    redis.eval = (async () => {
      throw new Error("offline");
    }) as typeof redis.eval;
    try {
      await assert.rejects(
        () => enforceRateLimit(`${prefix}:offline`, 1, 60),
        (error: unknown) =>
          error instanceof ServiceUnavailableError &&
          error.code === "ABUSE_PROTECTION_UNAVAILABLE",
      );
    } finally {
      redis.eval = original;
    }
  });
});
