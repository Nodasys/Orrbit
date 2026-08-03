import {
  selectUpdateChannelSchema,
  updateCancelSchema,
  updateCheckQuerySchema,
  updateInstallSchema,
} from "@orrbit/shared";
import type { FastifyInstance } from "fastify";
import { enforceRateLimit, rateLimitKey } from "../../lib/rate-limit.js";
import { authenticate, requireUser } from "../../middlewares/authenticate.js";
import * as updatesService from "./updates.service.js";

export async function updatesRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", authenticate);

  app.get("/updates/access", async (request) =>
    updatesService.getUpdateAccess(requireUser(request).id),
  );

  app.get("/updates/config", async (request) => ({
    config: await updatesService.getUpdateConfig(requireUser(request).id),
  }));

  app.patch("/updates/config/channel", async (request) => {
    const { channel } = selectUpdateChannelSchema.parse(request.body);
    return {
      config: await updatesService.updateReleaseChannel(requireUser(request).id, channel),
    };
  });

  app.post("/updates/check", async (request) => {
    const userId = requireUser(request).id;
    await enforceRateLimit(rateLimitKey("updates-check", userId), 10, 3600);
    const query = updateCheckQuerySchema.parse(request.query ?? {});
    return updatesService.checkForUpdates(userId, query.force ?? false);
  });

  app.get("/updates/availability", async (request) =>
    updatesService.getUpdateAvailability(requireUser(request).id),
  );

  app.get("/updates/operation", async (request) => ({
    operation: await updatesService.getCurrentOperation(requireUser(request).id),
  }));

  app.post("/updates/install", async (request, reply) => {
    const userId = requireUser(request).id;
    await enforceRateLimit(rateLimitKey("updates-install", userId), 3, 86400);
    const operation = await updatesService.startUpdateInstall(
      userId,
      updateInstallSchema.parse(request.body),
    );
    return reply.status(202).send({ operation });
  });

  app.post("/updates/cancel", async (request) => ({
    operation: await updatesService.cancelUpdateDownload(
      requireUser(request).id,
      updateCancelSchema.parse(request.body),
    ),
  }));

  app.get("/updates/history", async (request) => ({
    history: await updatesService.listUpdateHistory(requireUser(request).id),
  }));
}
