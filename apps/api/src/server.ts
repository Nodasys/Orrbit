import { env } from "./config/env.js";
import { buildApp } from "./app.js";
import { bootstrapInstanceAuthorization } from "./modules/instance-admin/instance-roles.seed.js";
import { initSocketServer } from "./websocket/index.js";
import { disconnectPrisma } from "./lib/prisma.js";
import { disconnectRedis } from "./lib/redis.js";

async function main() {
  await bootstrapInstanceAuthorization();

  const app = await buildApp();

  // Ensure the underlying HTTP server exists before attaching Socket.IO.
  await app.ready();
  const io = initSocketServer(app.server);

  await app.listen({ host: env.API_HOST, port: env.API_PORT });
  app.log.info(`Orrbit API listening on http://${env.API_HOST}:${env.API_PORT}`);

  const shutdown = async (signal: string) => {
    app.log.info(`Received ${signal}, shutting down...`);
    try {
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
