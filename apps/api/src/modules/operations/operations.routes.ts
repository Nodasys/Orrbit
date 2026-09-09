import { timingSafeEqual } from "node:crypto";
import { CLIENT_CAPABILITIES, INSTANCE_PERMISSIONS } from "@orrbit/shared";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { env } from "../../config/env.js";
import { renderPrometheus } from "../../lib/metrics.js";
import { prisma } from "../../lib/prisma.js";
import { enforceRateLimit, rateLimitKey } from "../../lib/rate-limit.js";
import { recordSecurityAudit } from "../../lib/security-audit.js";
import { authenticate } from "../../middlewares/authenticate.js";
import {
  featureFlagRuleSchema,
  listFeatureFlagAudit,
  listFeatureFlags,
  updateFeatureFlag,
} from "../feature-flags/feature-flag.service.js";
import { enqueueDailyRetention } from "../lifecycle/retention.service.js";
import { runMediaCleanup } from "../media/cleanup.service.js";
import { getMediaSettings } from "../media/quota.service.js";
import { createBackup, listBackups, restoreTest, verifyBackup } from "./backup.service.js";
import {
  auditOperatorAction,
  getOperationsOverview,
  requireOperator,
  requireOperatorReauthentication,
  setMaintenance,
} from "./operations.service.js";
import { getReliabilityResult, listReliabilityResults } from "./reliability-results.service.js";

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
const capabilityValues = Object.values(CLIENT_CAPABILITIES) as [
  (typeof CLIENT_CAPABILITIES)[keyof typeof CLIENT_CAPABILITIES],
  ...(typeof CLIENT_CAPABILITIES)[keyof typeof CLIENT_CAPABILITIES][],
];
const featureFlagIdSchema = z.object({
  flagId: z.string().regex(/^[A-Za-z][A-Za-z0-9_.-]{1,79}$/),
});
const featureFlagSchema = reauthSchema.extend({
  description: z.string().trim().min(1).max(500),
  owner: z.string().trim().min(1).max(100),
  defaultValue: z.boolean(),
  safeFallback: z.boolean(),
  scope: z.enum([
    "global",
    "platform",
    "client_version",
    "backend_version",
    "account",
    "workspace",
    "percentage",
    "internal",
    "channel",
  ]),
  rules: z.array(featureFlagRuleSchema).max(100).default([]),
  requiredCapabilities: z.array(z.enum(capabilityValues)).max(capabilityValues.length).default([]),
  expiresAt: z.string().datetime().nullable().optional(),
  reviewAt: z.string().datetime().nullable().optional(),
  reason: z.string().trim().max(500).optional(),
});
const retentionPolicyIdSchema = z.object({
  policyId: z.string().regex(/^[a-z][a-z0-9_]{1,79}$/),
});
const retentionPolicySchema = reauthSchema.extend({
  retentionDays: z.number().int().min(0).max(36500),
  enabled: z.boolean(),
  protectedActionPrefixes: z.array(z.string().trim().min(1).max(100)).max(50),
});
const reliabilityQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
const reliabilityRunSchema = z.object({
  runId: z.string().regex(/^[a-zA-Z0-9._-]{8,160}$/),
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
    const token = request.headers.authorization?.replace(/^Bearer\s+/i, "") ?? "";
    const expected = env.METRICS_TOKEN ?? "";
    const valid =
      expected.length > 0 &&
      token.length === expected.length &&
      timingSafeEqual(Buffer.from(token), Buffer.from(expected));
    if (!valid) {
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
    operator.get("/operations/reliability/results", async (request) => {
      await requireOperator(request, INSTANCE_PERMISSIONS.VIEW_DIAGNOSTICS);
      const { limit } = reliabilityQuerySchema.parse(request.query);
      return { runs: await listReliabilityResults(limit) };
    });
    operator.get("/operations/reliability/results/:runId", async (request) => {
      await requireOperator(request, INSTANCE_PERMISSIONS.VIEW_DIAGNOSTICS);
      const { runId } = reliabilityRunSchema.parse(request.params);
      return { run: await getReliabilityResult(runId) };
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
    operator.get("/operations/features", async (request) => {
      await requireOperator(request, INSTANCE_PERMISSIONS.MANAGE_ADVANCED_SETTINGS);
      return { flags: await listFeatureFlags() };
    });
    operator.get("/operations/lifecycle", async (request) => {
      await requireOperator(request, INSTANCE_PERMISSIONS.VIEW_AUDIT_LOG);
      const [jobs, policies] = await Promise.all([
        prisma.lifecycleJob.findMany({
          orderBy: { createdAt: "desc" },
          take: 100,
        }),
        prisma.retentionPolicy.findMany({ orderBy: { id: "asc" } }),
      ]);
      return {
        jobs: jobs.map((job) => ({
          ...job,
          runAfter: job.runAfter.toISOString(),
          lockedAt: job.lockedAt?.toISOString() ?? null,
          completedAt: job.completedAt?.toISOString() ?? null,
          createdAt: job.createdAt.toISOString(),
          updatedAt: job.updatedAt.toISOString(),
          publicTokenHash: undefined,
        })),
        policies,
      };
    });
    operator.put("/operations/retention/:policyId", async (request) => {
      const { policyId } = retentionPolicyIdSchema.parse(request.params);
      const input = retentionPolicySchema.parse(request.body);
      const actorId = await requireOperatorReauthentication(
        request,
        input,
        INSTANCE_PERMISSIONS.MANAGE_ADVANCED_SETTINGS,
      );
      const updated = await prisma.retentionPolicy.update({
        where: { id: policyId },
        data: {
          retentionDays: input.retentionDays,
          enabled: input.enabled,
          protectedActionPrefixes: input.protectedActionPrefixes,
        },
      });
      await recordSecurityAudit({
        userId: actorId,
        action: "operator.retention_policy_updated",
        metadata: { policyId, retentionDays: input.retentionDays, enabled: input.enabled },
      });
      return { policy: updated };
    });
    operator.post("/operations/retention/run", async (request, reply) => {
      const input = reauthSchema.parse(request.body);
      await requireOperatorReauthentication(
        request,
        input,
        INSTANCE_PERMISSIONS.MANAGE_ADVANCED_SETTINGS,
      );
      const job = await enqueueDailyRetention(new Date(), `:manual:${Date.now()}`);
      return reply.status(202).send({ jobId: job.id });
    });
    operator.get("/operations/features/:flagId/audit", async (request) => {
      await requireOperator(request, INSTANCE_PERMISSIONS.VIEW_AUDIT_LOG);
      const { flagId } = featureFlagIdSchema.parse(request.params);
      return { history: await listFeatureFlagAudit(flagId) };
    });
    operator.put("/operations/features/:flagId", async (request) => {
      const { flagId } = featureFlagIdSchema.parse(request.params);
      const input = featureFlagSchema.parse(request.body);
      const actorId = await requireOperatorReauthentication(
        request,
        input,
        INSTANCE_PERMISSIONS.MANAGE_ADVANCED_SETTINGS,
      );
      const flag = await updateFeatureFlag({
        id: flagId,
        actorId,
        description: input.description,
        owner: input.owner,
        defaultValue: input.defaultValue,
        safeFallback: input.safeFallback,
        scope: input.scope,
        rules: input.rules,
        requiredCapabilities: input.requiredCapabilities,
        expiresAt:
          input.expiresAt === undefined
            ? undefined
            : input.expiresAt === null
              ? null
              : new Date(input.expiresAt),
        reviewAt:
          input.reviewAt === undefined
            ? undefined
            : input.reviewAt === null
              ? null
              : new Date(input.reviewAt),
        reason: input.reason,
      });
      await auditOperatorAction(request, "operator.feature_flag_changed", flagId, "success");
      return { flag };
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
        await auditOperatorAction(
          request,
          "operator.backup_verified",
          params.backupId,
          "failure",
          error instanceof Error ? error.message : "Verification failed",
        );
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
        await auditOperatorAction(
          request,
          "operator.restore_test",
          params.backupId,
          "failure",
          error instanceof Error ? error.message : "Restore test failed",
        );
        throw error;
      }
    });
    operator.post("/operations/maintenance", async (request) => ({
      maintenance: await setMaintenance(request, maintenanceSchema.parse(request.body)),
    }));
  });
}
