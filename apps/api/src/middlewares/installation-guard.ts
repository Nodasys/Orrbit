import type { FastifyReply, FastifyRequest } from "fastify";
import { ForbiddenError } from "../lib/errors.js";
import { isInstallationConfigured } from "../modules/installation/installation.service.js";

const INSTALLATION_PREFIX = "/api/installation";
const ALLOWED_DURING_SETUP = new Set([
  "/health",
  `${INSTALLATION_PREFIX}/status`,
  `${INSTALLATION_PREFIX}/progress`,
  `${INSTALLATION_PREFIX}/start`,
  `${INSTALLATION_PREFIX}/language`,
  `${INSTALLATION_PREFIX}/administrator`,
  `${INSTALLATION_PREFIX}/instance`,
  `${INSTALLATION_PREFIX}/storage/options`,
  `${INSTALLATION_PREFIX}/storage/test`,
  `${INSTALLATION_PREFIX}/storage`,
  `${INSTALLATION_PREFIX}/network/options`,
  `${INSTALLATION_PREFIX}/network/test`,
  `${INSTALLATION_PREFIX}/network`,
  `${INSTALLATION_PREFIX}/startup`,
  `${INSTALLATION_PREFIX}/backup`,
  `${INSTALLATION_PREFIX}/review`,
  `${INSTALLATION_PREFIX}/apply`,
  `${INSTALLATION_PREFIX}/validation/retry`,
  `${INSTALLATION_PREFIX}/complete`,
  "/api/instance/bootstrap",
  "/api/auth/username/check",
  "/api/auth/refresh",
  "/api/auth/me",
  "/api/system/health",
  "/api/system/version",
]);

const BLOCKED_DURING_SETUP = new Set([
  "/api/auth/register",
  "/api/auth/login",
  "/api/auth/login/2fa",
]);

export async function installationSetupGuard(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  const path = request.url.split("?")[0] ?? request.url;
  const configured = await isInstallationConfigured();

  if (!configured) {
    if (
      path.startsWith("/api/") &&
      !ALLOWED_DURING_SETUP.has(path) &&
      !path.startsWith(INSTALLATION_PREFIX)
    ) {
      throw new ForbiddenError("Complete the installation wizard before using Orrbit");
    }
    if (BLOCKED_DURING_SETUP.has(path)) {
      throw new ForbiddenError("Use the installation wizard to create your account");
    }
    return;
  }

  if (
    path.startsWith(INSTALLATION_PREFIX) &&
    path !== `${INSTALLATION_PREFIX}/status` &&
    path !== `${INSTALLATION_PREFIX}/reset`
  ) {
    return reply.status(404).send({
      error: { code: "NOT_FOUND", message: "Installation is already complete" },
    });
  }
}
