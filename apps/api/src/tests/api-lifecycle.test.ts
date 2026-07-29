import assert from "node:assert/strict";
import { test } from "node:test";
import { closeApiDataClients } from "../lib/api-lifecycle.js";
import { prisma } from "../lib/prisma.js";
import { redis } from "../lib/redis.js";

test("shared API data clients close within the shutdown budget", async () => {
  await Promise.all([prisma.$queryRaw`SELECT 1`, redis.ping()]);

  const timeout = new Promise<never>((_resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error("API data clients did not close within 5 seconds")),
      5_000,
    );
    timer.unref();
  });

  await Promise.race([closeApiDataClients(), timeout]);
  assert.equal(redis.status, "end");
});
