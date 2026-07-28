import type { FastifyInstance } from "fastify";
import {
  changePasswordSchema,
  requestAccountDeletionSchema,
  confirmPasswordSchema,
  exportIdParamSchema,
  exportDownloadTokenSchema,
  exportSectionsSchema,
  notificationPreferencesSchema,
  revokeOtherSessionsSchema,
  sessionIdParamSchema,
  settingsPageQuerySchema,
  updatePreferencesSchema,
  updateProfileSchema,
  updateSessionSchema,
} from "@orrbit/shared";
import { authenticate, requireUser } from "../../middlewares/authenticate.js";
import { BadRequestError } from "../../lib/errors.js";
import * as accountService from "./account.service.js";
import * as avatarService from "./avatar.service.js";
import * as auditService from "./audit.service.js";
import * as exportService from "./export.service.js";
import * as preferenceService from "./preferences.service.js";
import * as sessionService from "./session.service.js";
import * as accountLifecycleService from "../lifecycle/account-lifecycle.service.js";

export async function settingsRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", authenticate);

  app.get("/settings/profile", async (request) => {
    const profile = await accountService.getProfile(requireUser(request).id);
    return { profile };
  });

  app.patch("/settings/profile", async (request) => {
    const profile = await accountService.updateProfile(
      requireUser(request).id,
      updateProfileSchema.parse(request.body),
    );
    return { profile };
  });

  app.post("/settings/avatar", async (request) => {
    const file = await request.file();
    if (!file) throw new BadRequestError("No avatar file uploaded");
    const profile = await avatarService.uploadAvatar(requireUser(request).id, file);
    return { profile };
  });

  app.delete("/settings/avatar", async (request, reply) => {
    const profile = await avatarService.removeAvatar(requireUser(request).id);
    return reply.send({ profile });
  });

  app.put("/settings/password", async (request, reply) => {
    await accountService.changePassword(
      requireUser(request).id,
      changePasswordSchema.parse(request.body),
    );
    return reply.status(204).send();
  });

  app.get("/settings/preferences", async (request) => ({
    preferences: await preferenceService.getPreferences(requireUser(request).id),
  }));

  app.put("/settings/preferences", async (request) => ({
    preferences: await preferenceService.updatePreferences(
      requireUser(request).id,
      updatePreferencesSchema.parse(request.body),
    ),
  }));

  app.get("/settings/notifications", async (request) => ({
    preferences: await preferenceService.getNotificationPreferences(
      requireUser(request).id,
    ),
  }));

  app.put("/settings/notifications", async (request) => ({
    preferences: await preferenceService.updateNotificationPreferences(
      requireUser(request).id,
      notificationPreferencesSchema.parse(request.body),
    ),
  }));

  app.get("/settings/sessions", async (request) => {
    const currentSessionId = request.headers["x-session-id"];
    return {
      sessions: await sessionService.listSessions(
        requireUser(request).id,
        typeof currentSessionId === "string" ? currentSessionId : undefined,
      ),
    };
  });

  app.patch("/settings/sessions/:sessionId", async (request) => {
    const { sessionId } = sessionIdParamSchema.parse(request.params);
    return {
      session: await sessionService.updateSession(
        requireUser(request).id,
        sessionId,
        updateSessionSchema.parse(request.body),
      ),
    };
  });

  app.delete("/settings/sessions/:sessionId", async (request, reply) => {
    const { sessionId } = sessionIdParamSchema.parse(request.params);
    await sessionService.revokeSession(requireUser(request).id, sessionId);
    return reply.status(204).send();
  });

  app.post("/settings/sessions/revoke-others", async (request) => {
    const { keepSessionId } = revokeOtherSessionsSchema.parse(request.body ?? {});
    const revokedCount = await sessionService.revokeOtherSessions(
      requireUser(request).id,
      keepSessionId,
    );
    return { revokedCount };
  });

  app.post("/settings/account/disable", async (request, reply) => {
    const { password } = confirmPasswordSchema.parse(request.body);
    await accountService.disableAccount(requireUser(request).id, password);
    return reply.status(204).send();
  });

  app.delete("/settings/account", async (request, reply) => {
    const result = await accountLifecycleService.requestAccountDeletion(
      requireUser(request).id,
      requestAccountDeletionSchema.parse(request.body),
    );
    return reply.status(202).send(result);
  });

  app.get("/settings/activity", async (request) => {
    const query = settingsPageQuerySchema.parse(request.query);
    return auditService.listAuditEvents({
      actorId: requireUser(request).id,
      ...query,
    });
  });

  app.post("/settings/exports", async (request, reply) => {
    const job = await exportService.requestExport(
      requireUser(request).id,
      exportSectionsSchema.parse(request.body),
    );
    return reply.status(202).send({ job });
  });

  app.get("/settings/exports", async (request) => ({
    jobs: await exportService.listExports(requireUser(request).id),
  }));

  app.get("/settings/exports/:exportId", async (request) => {
    const { exportId } = exportIdParamSchema.parse(request.params);
    return {
      job: await exportService.getExport(requireUser(request).id, exportId),
    };
  });

  app.post("/settings/exports/:exportId/download-token", async (request) => {
    const { exportId } = exportIdParamSchema.parse(request.params);
    return exportService.issueExportDownloadToken(
      requireUser(request).id,
      exportId,
    );
  });

  app.get("/settings/exports/:exportId/download", async (request, reply) => {
    const { exportId } = exportIdParamSchema.parse(request.params);
    const { token } = exportDownloadTokenSchema.parse(request.query);
    const payload = await exportService.downloadExport(
      requireUser(request).id,
      exportId,
      token,
    );
    reply.header(
      "Content-Disposition",
      `attachment; filename="orrbit-export-${exportId}.json"`,
    );
    return reply.type("application/json").send(payload);
  });

  app.get("/settings/capabilities", async () => ({
    capabilities: {
      available: {
        profile: true,
        password: true,
        sessions: true,
        notifications: true,
        localJsonExport: true,
        twoFactorAuthentication: true,
      },
      unavailable: Object.fromEntries(
        [
          "passkeys",
          "emailNotifications",
          "mobilePushNotifications",
          "oauthApplications",
          "webhooks",
          "bots",
          "calendarIntegrations",
          "cloudStorageIntegrations",
          "connectedApps",
        ].map((key) => [
          key,
          {
            available: false,
            reason: "No external provider or private backend is configured",
          },
        ]),
      ),
    },
  }));
}
