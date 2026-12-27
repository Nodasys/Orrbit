import {
  desktopCrashBatchSchema,
  desktopHealthSummaryQuerySchema,
  desktopRolloutHaltSchema,
  desktopRolloutQuerySchema,
  desktopVersionStartSchema,
} from "@orrbit/shared";
import type { FastifyInstance } from "fastify";
import { enforceDualRateLimit, rateLimitKey } from "../../lib/rate-limit.js";
import { authenticate, requireUser } from "../../middlewares/authenticate.js";
import * as service from "./desktop-health.service.js";

const BODY_LIMIT = 128 * 1024;

/** Sent by desktop apps without an account: a crash can happen before anyone signs in. */
export async function desktopHealthPublicRoutes(app: FastifyInstance): Promise<void> {
  app.post("/desktop-health/crashes", { bodyLimit: BODY_LIMIT }, async (request, reply) => {
    await enforceDualRateLimit(
      rateLimitKey("desktop-crash", request.ip),
      { limit: 10, windowSeconds: 60 },
      { limit: 200, windowSeconds: 24 * 60 * 60 },
      "DESKTOP_HEALTH_RATE_LIMITED",
    );
    const { reports } = desktopCrashBatchSchema.parse(request.body);
    const accepted = await service.recordCrashReports(reports);
    reply.code(202);
    return { accepted };
  });

  app.post("/desktop-health/starts", { bodyLimit: 4096 }, async (request, reply) => {
    await enforceDualRateLimit(
      rateLimitKey("desktop-start", request.ip),
      { limit: 10, windowSeconds: 60 },
      { limit: 300, windowSeconds: 24 * 60 * 60 },
      "DESKTOP_HEALTH_RATE_LIMITED",
    );
    await service.recordVersionStart(desktopVersionStartSchema.parse(request.body));
    reply.code(204);
    return null;
  });

  app.get("/desktop-health/rollout", async (request, reply) => {
    await enforceDualRateLimit(
      rateLimitKey("desktop-rollout", request.ip),
      { limit: 30, windowSeconds: 60 },
      { limit: 2000, windowSeconds: 24 * 60 * 60 },
      "DESKTOP_HEALTH_RATE_LIMITED",
    );
    const { channel } = desktopRolloutQuerySchema.parse(request.query ?? {});
    reply.header("Cache-Control", "no-store");
    return service.getRolloutStatus(channel);
  });
}

export async function desktopHealthAdminRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", authenticate);

  app.get("/desktop-health/access", async (request) =>
    service.getDesktopHealthAccess(requireUser(request).id),
  );

  app.get("/desktop-health/summary", async (request) => {
    const { days } = desktopHealthSummaryQuerySchema.parse(request.query ?? {});
    return service.getHealthSummary(requireUser(request).id, days);
  });

  app.post("/desktop-health/rollout/halt", async (request, reply) => {
    const { channel, version } = desktopRolloutHaltSchema.parse(request.body);
    await service.haltRollout(requireUser(request).id, channel, version);
    reply.code(204);
    return null;
  });

  app.post("/desktop-health/rollout/resume", async (request, reply) => {
    const { channel, version } = desktopRolloutHaltSchema.parse(request.body);
    await service.resumeRollout(requireUser(request).id, channel, version);
    reply.code(204);
    return null;
  });
}
