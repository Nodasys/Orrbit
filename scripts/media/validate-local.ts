import { spawnSync } from "node:child_process";
import { withMediaTestDatabase } from "./test-database.js";

async function main(): Promise<void> {
  await withMediaTestDatabase((databaseUrl) => {
    const result = spawnSync(
      process.execPath,
      [
        "--import",
        "tsx",
        "--import",
        "./apps/api/src/tests/test-lifecycle.ts",
        "--test",
        "apps/api/src/modules/media/quota.integration.test.ts",
        "apps/api/src/modules/media/upload.integration.test.ts",
      ],
      {
        env: {
          ...process.env,
          DATABASE_URL: databaseUrl,
          TEST_DATABASE_URL: databaseUrl,
        },
        stdio: "inherit",
      },
    );
    if (result.status !== 0) throw new Error(`Local media workflow exited ${result.status}`);
  });
  console.log(
    "Local media validation passed: quota, resumable upload, deduplication, access, range, and cleanup.",
  );
}

void main();
