import {
  CLIENT_CAPABILITIES,
  E2EE_READINESS,
  isE2eeProductionReady,
} from "@orrbit/shared";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { authenticate, requireUser } from "../../middlewares/authenticate.js";
import { AppError } from "../../lib/errors.js";
import { recordSecurityAudit } from "../../lib/security-audit.js";
import { getInstalledVersion } from "../../lib/version.js";
import {
  assertExplicitClientCapabilities,
  clientDescriptorFromHeaders,
} from "../compatibility/compatibility.service.js";
import {
  isFeatureEnabled,
} from "../feature-flags/feature-flag.service.js";
import {
  listCryptographicDevices,
  registerFoundationDevice,
  revokeCryptographicDevice,
} from "./device-directory.service.js";

const deviceInput = z
  .object({
    displayName: z.string().trim().min(1).max(100),
    platform: z.string().trim().min(1).max(40),
  })
  .strict();
const deviceParams = z.object({ deviceId: z.string().uuid() }).strict();
const foundationCapabilities = [
  CLIENT_CAPABILITIES.E2EE_FOUNDATION_V1,
  CLIENT_CAPABILITIES.CRYPTOGRAPHIC_DEVICE_REGISTRY_V1,
] as const;

async function requireFoundationClient(
  headers: Parameters<typeof assertExplicitClientCapabilities>[0],
  userId: string,
): Promise<void> {
  try {
    assertExplicitClientCapabilities(headers, foundationCapabilities);
  } catch (error) {
    await recordSecurityAudit({
      userId,
      action: "e2ee.unsupported_client_blocked",
      metadata: { reason: "missing_explicit_foundation_capability" },
    });
    throw error;
  }
  const descriptor = clientDescriptorFromHeaders(headers);
  if (
    !(await isFeatureEnabled("e2eeFoundationEnabled", {
      userId,
      backendVersion: getInstalledVersion(),
      platform: descriptor.platform,
      channel: descriptor.channel,
      clientVersion: descriptor.clientVersion,
      capabilities: descriptor.capabilities,
    }))
  ) {
    await recordSecurityAudit({
      userId,
      action: "e2ee.foundation_access_blocked",
      metadata: { reason: "foundation_feature_disabled" },
    });
    throw new AppError(
      503,
      "E2EE_FOUNDATION_DISABLED",
      "The E2EE foundation is disabled.",
    );
  }
}

export async function e2eeRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", authenticate);

  app.get("/e2ee/readiness", async (request) => {
    const descriptor = clientDescriptorFromHeaders(request.headers);
    const userId = requireUser(request).id;
    const context = {
      userId,
      backendVersion: getInstalledVersion(),
      platform: descriptor.platform,
      channel: descriptor.channel,
      clientVersion: descriptor.clientVersion,
      capabilities: descriptor.capabilities,
    };
    const [foundationEnabled, protocolSpikeEnabled, directMessageCreationEnabled] =
      await Promise.all([
        isFeatureEnabled("e2eeFoundationEnabled", context),
        isFeatureEnabled("e2eeProtocolSpikeEnabled", context),
        isFeatureEnabled("e2eeDirectMessageCreationEnabled", context),
      ]);
    return {
      productionReady: isE2eeProductionReady(),
      directMessageCreationEnabled,
      protocolSpikePackaged: false as const,
      featureFlags: {
        foundationEnabled,
        protocolSpikeEnabled,
        directMessageCreationEnabled,
      },
      checks: E2EE_READINESS,
    };
  });

  app.get("/e2ee/devices", async (request) => {
    const userId = requireUser(request).id;
    await requireFoundationClient(request.headers, userId);
    return listCryptographicDevices(userId);
  });

  app.post("/e2ee/devices", async (request) => {
    const user = requireUser(request);
    const userId = user.id;
    await requireFoundationClient(request.headers, userId);
    return registerFoundationDevice(
      userId,
      deviceInput.parse(request.body),
      user.sessionId,
    );
  });

  app.post("/e2ee/devices/:deviceId/revoke", async (request) => {
    const userId = requireUser(request).id;
    await requireFoundationClient(request.headers, userId);
    return revokeCryptographicDevice(
      userId,
      deviceParams.parse(request.params).deviceId,
    );
  });
}
