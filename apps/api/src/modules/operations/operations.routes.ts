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
import { runMediaCleanup } from "../media/cleanup.service.js";
import { prisma } from "../../lib/prisma.js";
import { getMediaSettings } from "../media/quota.service.js";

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
const cleanupQuerySchema = z.object({
  batchLimit: z.coerce.number().int().min(1).max(500).default(100),
});
const reportQuerySchema = z.object({
  status: z.enum(["pending", "reviewing", "resolved", "dismissed"]).default("pending"),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
const reportActionSchema = reauthSchema.extend({
  status: z.enum(["reviewing", "resolved", "dismissed"]),
  note: z.string().trim().max(1000).optional(),
});
const reportIdSchema = z.object({ reportId: z.string().uuid() });
const mediaSettingsSchema = reauthSchema.extend({
  maxUserStorageBytes: z.number().int().positive().nullable().optional(),
  maxWorkspaceStorageBytes: z.number().int().positive().nullable().optional(),
  maxServerStorageBytes: z.number().int().positive().nullable().optional(),
  maxTemporaryBytes: z.number().int().positive().optional(),
  maxUserDailyUploadBytes: z.number().int().positive().optional(),
  maxWorkspaceDailyUploadBytes: z.number().int().positive().optional(),
});

function serializeMediaSettings(settings: Awaited<ReturnType<typeof getMediaSettings>>) {
  return {
    ...settings,
    maxUserStorageBytes:
      settings.maxUserStorageBytes == null ? null : Number(settings.maxUserStorageBytes),
    maxWorkspaceStorageBytes:
      settings.maxWorkspaceStorageBytes == null ? null : Number(settings.maxWorkspaceStorageBytes),
    maxServerStorageBytes:
      settings.maxServerStorageBytes == null ? null : Number(settings.maxServerStorageBytes),
    maxTemporaryBytes: Number(settings.maxTemporaryBytes),
    maxUserDailyUploadBytes: Number(settings.maxUserDailyUploadBytes),
    maxWorkspaceDailyUploadBytes: Number(settings.maxWorkspaceDailyUploadBytes),
  };
}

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
    operator.get("/operations/media/cleanup-preview", async (request) => {
      await requireOperator(request, INSTANCE_PERMISSIONS.MANAGE_STORAGE_SETTINGS);
      const { batchLimit } = cleanupQuerySchema.parse(request.query);
      const report = await runMediaCleanup({ dryRun: true, batchLimit });
      await auditOperatorAction(
        request,
        "operator.media_cleanup_previewed",
        "media",
        "success",
        JSON.stringify(report),
      );
      return report;
    });
    operator.get("/operations/media/settings", async (request) => {
      await requireOperator(request, INSTANCE_PERMISSIONS.MANAGE_STORAGE_SETTINGS);
      return { settings: serializeMediaSettings(await getMediaSettings()) };
    });
    operator.patch("/operations/media/settings", async (request) => {
      const input = mediaSettingsSchema.parse(request.body);
      await requireOperatorReauthentication(
        request,
        input,
        INSTANCE_PERMISSIONS.MANAGE_STORAGE_SETTINGS,
      );
      const current = await getMediaSettings();
      const values = Object.fromEntries(
        Object.entries(input)
          .filter(([key, value]) => !["password", "code"].includes(key) && value !== undefined)
          .map(([key, value]) => [key, value === null ? null : BigInt(value as number)]),
      );
      const settings = await prisma.mediaStorageSettings.update({
        where: { id: current.id },
        data: values,
      });
      await auditOperatorAction(request, "operator.media_settings_changed", current.id, "success");
      return { settings: serializeMediaSettings(settings) };
    });
    operator.get("/operations/reports", async (request) => {
      await requireOperator(request, INSTANCE_PERMISSIONS.VIEW_CONTENT);
      const input = reportQuerySchema.parse(request.query);
      const reports = await prisma.dmReport.findMany({
        where: { status: input.status },
        orderBy: { createdAt: "asc" },
        take: input.limit,
        select: {
          id: true,
          reporterId: true,
          targetUserId: true,
          conversationId: true,
          messageId: true,
          channelMessageId: true,
          workspaceId: true,
          reason: true,
          comment: true,
          contextMessageIds: true,
          status: true,
          reviewedAt: true,
          resolutionNote: true,
          createdAt: true,
        },
      });
      return { reports };
    });
    operator.post("/operations/reports/:reportId", async (request) => {
      const { reportId } = reportIdSchema.parse(request.params);
      const input = reportActionSchema.parse(request.body);
      const userId = await requireOperatorReauthentication(
        request,
        input,
        INSTANCE_PERMISSIONS.MANAGE_USERS,
      );
      const report = await prisma.dmReport.update({
        where: { id: reportId },
        data: {
          status: input.status,
          reviewedById: userId,
          reviewedAt: new Date(),
          resolutionNote: input.note ?? null,
        },
      });
      await auditOperatorAction(request, "operator.report_reviewed", reportId, "success");
      return { report };
    });
    operator.post("/operations/media/cleanup", async (request) => {
      const input = reauthSchema
        .extend({ batchLimit: z.number().int().min(1).max(500).default(100) })
        .parse(request.body);
      const userId = await requireOperatorReauthentication(
        request,
        input,
        INSTANCE_PERMISSIONS.MANAGE_STORAGE_SETTINGS,
      );
      await enforceRateLimit(rateLimitKey("operator-media-cleanup", userId), 4, 3600);
      const report = await runMediaCleanup({ dryRun: false, batchLimit: input.batchLimit });
      await auditOperatorAction(
        request,
        "operator.media_cleanup",
        "media",
        "success",
        JSON.stringify(report),
      );
      return report;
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
