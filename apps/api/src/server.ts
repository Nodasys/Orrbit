import { env } from "./config/env.js";
import { buildApp } from "./app.js";
import { bootstrapInstanceAuthorization } from "./modules/instance-admin/instance-roles.seed.js";
import { initSocketServer } from "./websocket/index.js";
import { disconnectPrisma } from "./lib/prisma.js";
import { disconnectRedis } from "./lib/redis.js";
import {
  compactSyncEvents,
  dispatchPendingSyncEvents,
} from "./modules/sync/sync.service.js";
import { runScheduledBackupIfDue } from "./modules/operations/backup.service.js";
import { getOperationsOverview } from "./modules/operations/operations.service.js";
import { reconcileMediaQuotaUsage } from "./modules/media/quota.service.js";
import { processLifecycleBatch } from "./modules/lifecycle/job.service.js";
import { enqueueDailyRetention } from "./modules/lifecycle/retention.service.js";

async function main() {
  await bootstrapInstanceAuthorization();
  await reconcileMediaQuotaUsage();
  await enqueueDailyRetention();

  const app = await buildApp();

  // Ensure the underlying HTTP server exists before attaching Socket.IO.
  await app.ready();
  const io = initSocketServer(app.server);
  const syncTimer = setInterval(() => {
    void dispatchPendingSyncEvents().catch((error) => app.log.error(error));
  }, 1_000);
  syncTimer.unref();
  const compactTimer = setInterval(() => {
    void compactSyncEvents().catch((error) => app.log.error(error));
  }, 24 * 60 * 60 * 1_000);
  compactTimer.unref();
  const operationsTimer = setInterval(() => {
    void getOperationsOverview(true).catch((error) => app.log.error(error));
    void runScheduledBackupIfDue().catch((error) => app.log.error(error));
    void enqueueDailyRetention().catch((error) => app.log.error(error));
  }, 60_000);
  operationsTimer.unref();
  let lifecycleRun: Promise<number> | null = null;
  const lifecycleTimer = setInterval(() => {
    if (lifecycleRun) return;
    lifecycleRun = processLifecycleBatch()
      .catch((error) => {
        app.log.error(error);
        return 0;
      })
      .finally(() => {
        lifecycleRun = null;
      });
  }, 1_000);
  lifecycleTimer.unref();

  await app.listen({ host: env.API_HOST, port: env.API_PORT });
  app.log.info(`Orrbit API listening on http://${env.API_HOST}:${env.API_PORT}`);

  const shutdown = async (signal: string) => {
    app.log.info(`Received ${signal}, shutting down...`);
    try {
      clearInterval(syncTimer);
      clearInterval(compactTimer);
      clearInterval(operationsTimer);
      clearInterval(lifecycleTimer);
      await lifecycleRun;
      await io.close();
      await app.close();
      await disconnectPrisma();
      await disconnectRedis();
      process.exit(0);
    } catch (err) {
      app.log.error(err);
      process.exit(1);
    }
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((err) => {
  console.error("Failed to start Orrbit API:", err);
  process.exit(1);
});
