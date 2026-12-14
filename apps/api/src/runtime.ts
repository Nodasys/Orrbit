import type { FastifyInstance } from "fastify";
import type { Server as SocketServer } from "socket.io";
import { buildApp } from "./app.js";
import { env } from "./config/env.js";
import { closeApiDataClients } from "./lib/api-lifecycle.js";
import { bootstrapInstanceAuthorization } from "./modules/instance-admin/instance-roles.seed.js";
import { announcePublishedUpdates } from "./modules/integrations/webhook.service.js";
import { processLifecycleBatch } from "./modules/lifecycle/job.service.js";
import { enqueueDailyRetention } from "./modules/lifecycle/retention.service.js";
import { reconcileMediaQuotaUsage } from "./modules/media/quota.service.js";
import { runScheduledBackupIfDue } from "./modules/operations/backup.service.js";
import { getOperationsOverview } from "./modules/operations/operations.service.js";
import { compactSyncEvents, dispatchPendingSyncEvents } from "./modules/sync/sync.service.js";
import { initSocketServer } from "./websocket/index.js";

export type ApiRuntime = {
  app: FastifyInstance;
  stop: () => Promise<void>;
};

let activeRuntime: ApiRuntime | null = null;
let starting: Promise<ApiRuntime> | null = null;

function closeSocketServer(io: SocketServer): Promise<void> {
  return new Promise((resolve) => io.close(() => resolve()));
}

export function startApiRuntime(): Promise<ApiRuntime> {
  if (activeRuntime) return Promise.resolve(activeRuntime);
  if (starting) return starting;

  starting = startApiRuntimeOnce().finally(() => {
    starting = null;
  });
  return starting;
}

async function startApiRuntimeOnce(): Promise<ApiRuntime> {
  let app: FastifyInstance | null = null;
  let io: SocketServer | null = null;
  const timers: NodeJS.Timeout[] = [];
  let lifecycleRun: Promise<number> | null = null;
  let stopping: Promise<void> | null = null;

  const stop = (): Promise<void> => {
    if (stopping) return stopping;
    stopping = (async () => {
      for (const timer of timers) clearInterval(timer);
      const pendingLifecycle = lifecycleRun;
      // biome-ignore lint/nursery/noFloatingPromises: Biome 2.5.6 misclassifies this awaited nullable promise.
      if (pendingLifecycle) await pendingLifecycle;
      if (io) await closeSocketServer(io);
      if (app) await app.close();
      await closeApiDataClients();
      activeRuntime = null;
    })();
    return stopping;
  };

  try {
    await bootstrapInstanceAuthorization();
    await reconcileMediaQuotaUsage();
    await enqueueDailyRetention();

    app = await buildApp();
    await app.ready();
    io = initSocketServer(app.server);

    const every = (delay: number, task: () => void) => {
      const timer = setInterval(task, delay);
      timer.unref();
      timers.push(timer);
    };

    every(1_000, () => {
      void dispatchPendingSyncEvents().catch((error) => app?.log.error(error));
    });
    every(24 * 60 * 60 * 1_000, () => {
      void compactSyncEvents().catch((error) => app?.log.error(error));
    });
    every(60_000, () => {
      void getOperationsOverview(true).catch((error) => app?.log.error(error));
      void runScheduledBackupIfDue().catch((error) => app?.log.error(error));
      void enqueueDailyRetention().catch((error) => app?.log.error(error));
    });
    every(1_000, () => {
      if (lifecycleRun) return;
      lifecycleRun = processLifecycleBatch()
        .catch((error) => {
          app?.log.error(error);
          return 0;
        })
        .finally(() => {
          lifecycleRun = null;
        });
    });

    if (env.NODE_ENV !== "test") {
      const announce = () => {
        void announcePublishedUpdates().catch((error) => app?.log.error(error));
      };
      const startup = setTimeout(announce, 15_000);
      startup.unref();
      timers.push(startup);
      every(30 * 60 * 1_000, announce);
    }

    await app.listen({ host: env.API_HOST, port: env.API_PORT });
    app.log.info(`Orrbit API listening on http://${env.API_HOST}:${env.API_PORT}`);

    activeRuntime = { app, stop };
    return activeRuntime;
  } catch (error) {
    await stop();
    throw error;
  }
}
