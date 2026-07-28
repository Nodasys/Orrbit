import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { INSTANCE_PERMISSIONS } from "@orrbit/shared";
import { env } from "../../config/env.js";
import { authenticate } from "../../middlewares/authenticate.js";
import { enforceRateLimit, rateLimitKey } from "../../lib/rate-limit.js";
import { renderPrometheus } from "../../lib/metrics.js";
import { timingSafeEqual } from "node:crypto";
import { recordSecurityAudit } from "../../lib/security-audit.js";
import {
  createBackup,
  listBackups,
  restoreTest,
  verifyBackup,
} from "./backup.service.js";
import {
  auditOperatorAction,
  getOperationsOverview,
  requireOperator,
  requireOperatorReauthentication,
  setMaintenance,
} from "./operations.service.js";

const reauthSchema = z.object({
  password: z.string().min(1).max(200),
  code: z.string().trim().min(6).max(32).optional(),
});
const backupActionSchema = reauthSchema.extend({
  kind: z.enum(["manual", "scheduled", "pre_update", "safety"]).default("manual"),
  protected: z.boolean().default(true),
});
const backupIdSchema = z.object({ backupId: z.string().regex(/^[a-zA-Z0-9_-]{8,80}$/) });
const maintenanceSchema = reauthSchema.extend({
  enabled: z.boolean(),
  message: z.string().trim().max(300).optional(),
  estimatedEndAt: z.string().datetime().nullable().optional(),
});

export async function operationsRoutes(app: FastifyInstance): Promise<void> {
  app.post("/operations/internal/pre-update-backup", async (request, reply) => {
    const supplied = request.headers["x-updater-internal-token"];
    const expected = env.UPDATER_INTERNAL_TOKEN;
    const valid =
      typeof supplied === "string" &&
      supplied.length === expected.length &&
      timingSafeEqual(Buffer.from(supplied), Buffer.from(expected));
    if (!valid) return reply.code(401).send({ error: "Unauthorized" });
    const backup = await createBackup("pre_update", true);
    await recordSecurityAudit({
      action: "operator.pre_update_backup_created",
      ipAddress: request.ip,
      metadata: { backupId: backup.backupId },
    });
    return reply.code(201).send({ backup });
  });

  app.get("/metrics", async (request, reply) => {
    const token = request.headers.authorization?.replace(/^Bearer\s+/i, "");
    if (!env.METRICS_TOKEN || token !== env.METRICS_TOKEN) {
      return reply.code(401).send({ error: "Unauthorized" });
    }
    return reply.type("text/plain; version=0.0.4").send(renderPrometheus());
  });

  app.register(async (operator) => {
    operator.addHook("preHandler", authenticate);

    operator.get("/operations/access", async (request) => {
      await requireOperator(request);
      await auditOperatorAction(request, "operator.accessed", "dashboard", "success");
      return { allowed: true };
    });
    operator.get("/operations/overview", async (request) => {
      await requireOperator(request);
      return getOperationsOverview();
    });
    operator.get("/operations/backups", async (request) => {
      await requireOperator(request, INSTANCE_PERMISSIONS.MANAGE_BACKUPS);
      return { backups: await listBackups() };
    });
    operator.post("/operations/backups", async (request, reply) => {
      const input = backupActionSchema.parse(request.body);
      const userId = await requireOperatorReauthentication(
        request,
        input,
        INSTANCE_PERMISSIONS.MANAGE_BACKUPS,
      );
      await enforceRateLimit(rateLimitKey("operator-backup", userId), 4, 3600);
      try {
        const backup = await createBackup(input.kind, input.protected);
        await auditOperatorAction(request, "operator.backup_created", backup.backupId, "success");
        return reply.code(201).send({ backup });
      } catch (error) {
        await auditOperatorAction(
          request,
          "operator.backup_created",
          input.kind,
          "failure",
          error instanceof Error ? error.message : "Backup failed",
        );
        throw error;
      }
    });
    operator.post("/operations/backups/:backupId/verify", async (request) => {
      const params = backupIdSchema.parse(request.params);
      const input = reauthSchema.parse(request.body);
      await requireOperatorReauthentication(request, input, INSTANCE_PERMISSIONS.MANAGE_BACKUPS);
      try {
        const backup = await verifyBackup(params.backupId);
        await auditOperatorAction(request, "operator.backup_verified", params.backupId, "success");
        return { backup };
      } catch (error) {
        await auditOperatorAction(request, "operator.backup_verified", params.backupId, "failure", error instanceof Error ? error.message : "Verification failed");
        throw error;
      }
    });
    operator.post("/operations/backups/:backupId/restore-test", async (request) => {
      const params = backupIdSchema.parse(request.params);
      const input = reauthSchema.parse(request.body);
      await requireOperatorReauthentication(request, input, INSTANCE_PERMISSIONS.MANAGE_BACKUPS);
      try {
        const backup = await restoreTest(params.backupId);
        await auditOperatorAction(request, "operator.restore_test", params.backupId, "success");
        return { backup };
      } catch (error) {
        await auditOperatorAction(request, "operator.restore_test", params.backupId, "failure", error instanceof Error ? error.message : "Restore test failed");
        throw error;
      }
    });
    operator.post("/operations/maintenance", async (request) => ({
      maintenance: await setMaintenance(request, maintenanceSchema.parse(request.body)),
    }));
  });
}
