import type { FastifyInstance } from "fastify";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";
import { env } from "../config/env.js";
import { prisma } from "../lib/prisma.js";
import { redis } from "../lib/redis.js";

const apiRoot = dirname(fileURLToPath(import.meta.url));

async function bounded<T>(operation: Promise<T>, timeoutMs = 2_000): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      operation,
      new Promise<T>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error("Dependency check timed out")), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function checkDatabase(): Promise<"connected" | "disconnected"> {
  try {
    await bounded(prisma.$queryRaw`SELECT 1`);
    return "connected";
  } catch {
    return "disconnected";
  }
}

async function checkRedis(): Promise<"connected" | "disconnected"> {
  try {
    const pong = await bounded(redis.ping());
    return pong === "PONG" ? "connected" : "disconnected";
  } catch {
    return "disconnected";
  }
}

function checkStorage(): "available" | "unavailable" {
  const storageRoot = resolve(apiRoot, "..", "..", env.STORAGE_LOCAL_DIR);
  return existsSync(storageRoot) ? "available" : "unavailable";
}

export async function registerHealthRoutes(app: FastifyInstance): Promise<void> {
  app.get("/health", async (_request, reply) => {
    const [database, redisStatus] = await Promise.all([checkDatabase(), checkRedis()]);
    const storage = checkStorage();
    const ok = database === "connected" && redisStatus === "connected" && storage === "available";
    const body = {
      status: ok ? "ok" : "degraded",
      database,
      redis: redisStatus,
      storage,
    };
    return reply.status(ok ? 200 : 503).send(body);
  });
}
