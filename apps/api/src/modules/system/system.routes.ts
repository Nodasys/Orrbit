import type { FastifyInstance } from "fastify";
import * as systemService from "./system.service.js";

export async function systemRoutes(app: FastifyInstance): Promise<void> {
  app.get("/system/version", async () => ({
    version: await systemService.getInstalledVersionInfo(),
  }));

  app.get("/system/health", async () => systemService.getSystemHealth());
}
