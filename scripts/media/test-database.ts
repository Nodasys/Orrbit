import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { PrismaClient } from "@prisma/client";
import { config as loadEnv } from "dotenv";

loadEnv({ path: resolve(".env") });

export async function withMediaTestDatabase(
  run: (databaseUrl: string) => Promise<void> | void,
): Promise<void> {
  const sourceUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
  assert(sourceUrl, "TEST_DATABASE_URL or DATABASE_URL is required");
  const parsed = new URL(sourceUrl);
  assert(
    ["127.0.0.1", "localhost", "::1"].includes(parsed.hostname),
    "Media integration only creates disposable databases on localhost",
  );

  const databaseName = `orrbit_media_test_${process.pid}_${Date.now()}`;
  const adminUrl = new URL(sourceUrl);
  adminUrl.pathname = "/postgres";
  adminUrl.search = "";
  const databaseUrl = new URL(sourceUrl);
  databaseUrl.pathname = `/${databaseName}`;
  databaseUrl.searchParams.set("schema", "public");
  const admin = new PrismaClient({ datasources: { db: { url: adminUrl.toString() } } });

  try {
    await admin.$executeRawUnsafe(`CREATE DATABASE "${databaseName}"`);
    execFileSync(
      process.execPath,
      [
        resolve("node_modules/prisma/build/index.js"),
        "migrate",
        "deploy",
        "--schema",
        resolve("apps/api/prisma/schema.prisma"),
      ],
      {
        env: {
          ...process.env,
          DATABASE_URL: databaseUrl.toString(),
          TEST_DATABASE_URL: databaseUrl.toString(),
        },
        stdio: "inherit",
      },
    );
    await run(databaseUrl.toString());
  } finally {
    await admin.$executeRawUnsafe(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${databaseName}' AND pid <> pg_backend_pid()`,
    );
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${databaseName}"`);
    await admin.$disconnect();
  }
}
