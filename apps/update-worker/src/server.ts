import type { UpdateConfigDTO } from "@orrbit/shared";
import {
  selectUpdateChannelSchema,
  updateCancelSchema,
  updateCheckQuerySchema,
  updateInstallSchema,
} from "@orrbit/shared";
import Fastify from "fastify";
import { z } from "zod";
import { config } from "./config.js";
import { logger } from "./logger.js";
import { orchestrator } from "./orchestrator.js";
import { fileStore } from "./state/file-store.js";

const patchConfigSchema = z
  .object({
    enabled: z.boolean().optional(),
    automaticChecksEnabled: z.boolean().optional(),
    checkIntervalHours: z.coerce
      .number()
      .int()
      .positive()
      .max(24 * 30)
      .optional(),
    channel: selectUpdateChannelSchema.shape.channel.optional(),
    manifestSource: z.enum(["local", "http"]).optional(),
    automaticRollbackEnabled: z.boolean().optional(),
    downloadTimeoutSeconds: z.coerce.number().int().positive().max(3600).optional(),
    validationTimeoutSeconds: z.coerce.number().int().positive().max(3600).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one config field must be provided",
  });

function toConfigDto(stored: Awaited<ReturnType<typeof fileStore.loadConfig>>): UpdateConfigDTO {
  return {
    enabled: stored.enabled,
    automaticChecksEnabled: stored.automaticChecksEnabled,
    checkIntervalHours: stored.checkIntervalHours,
    channel: stored.channel,
    manifestSource: stored.manifestSource,
    automaticRollbackEnabled: stored.automaticRollbackEnabled,
    downloadTimeoutSeconds: stored.downloadTimeoutSeconds,
    validationTimeoutSeconds: stored.validationTimeoutSeconds,
  };
}

export async function buildServer() {
  const app = Fastify({
    logger: false,
    trustProxy: false,
  });

  app.addHook("onRequest", async (request, reply) => {
    const token = request.headers["x-updater-internal-token"];
    if (typeof token !== "string" || token !== config.internalToken) {
      return reply.code(401).send({ error: "Unauthorized" });
    }
  });

  app.get("/internal/version", async () => orchestrator.getInstalledVersion());

  app.get("/internal/config", async () => toConfigDto(await fileStore.loadConfig()));

  app.patch("/internal/config", async (request, reply) => {
    const patch = patchConfigSchema.parse(request.body);
    const current = await fileStore.loadConfig();
    const next = { ...current, ...patch };
    await fileStore.saveConfig(next);
    if (patch.manifestSource) {
      orchestrator.setManifestProvider(patch.manifestSource);
    }
    if (patch.channel) {
      await fileStore.updateOperation({ channel: patch.channel });
    }
    return reply.send(toConfigDto(next));
  });

  app.post("/internal/check", async (request, reply) => {
    const query = updateCheckQuerySchema.parse(request.query ?? {});
    try {
      const availability = await orchestrator.checkForUpdates(query.force ?? false);
      return reply.send(availability);
    } catch (error) {
      logger.error("Check endpoint failed", {
        error: error instanceof Error ? error.message : String(error),
      });
      return reply.code(500).send({
        error: error instanceof Error ? error.message : "Check failed",
        operation: orchestrator.getOperation(),
      });
    }
  });

  app.get("/internal/operation", async () => orchestrator.getOperation());

  app.get("/internal/availability", async () => orchestrator.getAvailability());

  app.post("/internal/install", async (request, reply) => {
    const body = updateInstallSchema.parse(request.body);
    try {
      const progress = await orchestrator.startInstall(body.targetVersion, body.channel);
      return reply.code(202).send(progress);
    } catch (error) {
      logger.error("Install endpoint failed", {
        error: error instanceof Error ? error.message : String(error),
      });
      return reply.code(409).send({
        error: error instanceof Error ? error.message : "Install failed",
        operation: orchestrator.getOperation(),
      });
    }
  });

  app.post("/internal/cancel", async (request, reply) => {
    const body = updateCancelSchema.parse(request.body);
    try {
      const progress = await orchestrator.cancel(body.operationId);
      return reply.send(progress);
    } catch (error) {
      return reply.code(409).send({
        error: error instanceof Error ? error.message : "Cancel failed",
      });
    }
  });

  app.get("/internal/history", async (request) => {
    const limit = z.coerce
      .number()
      .int()
      .positive()
      .max(200)
      .default(50)
      .parse((request.query as { limit?: string })?.limit);
    return fileStore.readHistory(limit);
  });

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof z.ZodError) {
      return reply.code(400).send({ error: "Validation failed", details: error.flatten() });
    }
    logger.error("Unhandled server error", {
      error: error instanceof Error ? error.message : String(error),
    });
    return reply.code(500).send({ error: "Internal server error" });
  });

  return app;
}

export async function startServer(): Promise<void> {
  const app = await buildServer();
  await app.listen({
    host: config.host,
    port: config.port,
  });
  logger.info("Update worker listening", { host: config.host, port: config.port });
}
