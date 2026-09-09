import {
  installationBackupSchema,
  installationInstanceSchema,
  installationLanguageSchema,
  installationNetworkSchema,
  installationResetSchema,
  installationStartupSchema,
  installationStorageSchema,
} from "@orrbit/shared";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { ForbiddenError } from "../../lib/errors.js";
import { verifyAccessToken } from "../../lib/tokens.js";
import * as installationService from "./installation.service.js";

function getInstallationToken(request: FastifyRequest): string | undefined {
  const header = request.headers["x-installation-session"];
  return typeof header === "string" ? header : undefined;
}

function getBearerUserId(request: FastifyRequest): string | undefined {
  const header = request.headers.authorization;
  if (!header?.startsWith("Bearer ")) return undefined;
  try {
    return verifyAccessToken(header.slice("Bearer ".length).trim()).sub;
  } catch {
    return undefined;
  }
}

async function resolveUser(request: FastifyRequest): Promise<string | undefined> {
  return installationService.resolveInstallationUserId(
    getInstallationToken(request),
    getBearerUserId(request),
  );
}

export async function installationRoutes(app: FastifyInstance): Promise<void> {
  app.get("/installation/status", async () => ({
    status: await installationService.getInstallationStatus(),
  }));

  app.get("/installation/progress", async () => ({
    progress: await installationService.getInstallationProgress(),
  }));

  app.post("/installation/start", async () => ({
    status: await installationService.startInstallation(),
  }));

  app.put("/installation/language", async (request) => ({
    status: await installationService.saveLanguage(installationLanguageSchema.parse(request.body)),
  }));

  app.post("/installation/back", async (request) => ({
    status: await installationService.goBackInstallation(await resolveUser(request)),
  }));

  app.post("/installation/administrator", async (request) => {
    const metadata = {
      name: "Installation wizard",
      ipAddress: request.ip,
      userAgent: String(request.headers["user-agent"] ?? "").slice(0, 512),
    };
    return {
      result: await installationService.createInitialAdministrator(
        request.body,
        metadata,
        getInstallationToken(request),
      ),
    };
  });

  app.put("/installation/instance", async (request) => ({
    status: await installationService.saveInstanceConfiguration(
      installationInstanceSchema.parse(request.body),
      await resolveUser(request),
    ),
  }));

  app.get("/installation/storage/options", async () => ({
    options: await installationService.getStorageOptionsForWizard(),
  }));

  app.post("/installation/storage/test", async (request) => ({
    result: await installationService.testStorageConfiguration(request.body),
  }));

  app.put("/installation/storage", async (request) => ({
    status: await installationService.saveStorageConfiguration(
      installationStorageSchema.parse(request.body),
      await resolveUser(request),
    ),
  }));

  app.get("/installation/network/options", async () => ({
    options: await installationService.getNetworkOptionsForWizard(),
  }));

  app.post("/installation/network/test", async (request) => ({
    result: await installationService.testNetworkConfiguration(request.body),
  }));

  app.put("/installation/network", async (request) => ({
    status: await installationService.saveNetworkConfiguration(
      installationNetworkSchema.parse(request.body),
      await resolveUser(request),
    ),
  }));

  app.put("/installation/startup", async (request) => ({
    status: await installationService.saveStartupConfiguration(
      installationStartupSchema.parse(request.body),
      await resolveUser(request),
    ),
  }));

  app.put("/installation/backup", async (request) => ({
    status: await installationService.saveBackupConfiguration(
      installationBackupSchema.parse(request.body),
      await resolveUser(request),
    ),
  }));

  app.get("/installation/review", async (request) => ({
    review: await installationService.getReview(await resolveUser(request)),
  }));

  app.post("/installation/apply", async (request) => ({
    progress: await installationService.applyInstallation(await resolveUser(request)),
  }));

  app.post("/installation/validation/retry", async (request) => ({
    progress: await installationService.retryValidation(await resolveUser(request)),
  }));

  app.get("/installation/complete", async () => ({
    summary: await installationService.getCompletionSummary(),
  }));

  app.post("/installation/reset", async (request) => {
    const userId = getBearerUserId(request);
    if (!userId) throw new ForbiddenError("Authentication required");
    return {
      result: await installationService.resetInstallation(
        userId,
        installationResetSchema.parse(request.body),
      ),
    };
  });
}
