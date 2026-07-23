import type { InstanceBootstrapDTO } from "@orrbit/shared";
import {
  ORRBIT_API_COMPATIBILITY_VERSION,
  ORRBIT_PRODUCT_ID,
} from "@orrbit/shared";
import { getInstalledVersion } from "../../lib/version.js";
import { isInstallationConfigured } from "../installation/installation.service.js";
import { prisma } from "../../lib/prisma.js";
import { smtpConfigured } from "../../config/env.js";

const DEFAULT_INSTANCE_NAME = "My Orrbit";

export async function getInstanceBootstrap(): Promise<InstanceBootstrapDTO> {
  const configured = await isInstallationConfigured();
  const installation = await prisma.installation.findUnique({ where: { id: "default" } });
  const instanceConfig = (installation?.instanceConfig ?? null) as { instanceName?: string } | null;

  return {
    product: ORRBIT_PRODUCT_ID,
    instanceId: installation?.id ?? "default",
    instanceName: configured ? (instanceConfig?.instanceName ?? DEFAULT_INSTANCE_NAME) : null,
    configured,
    setupAllowed: !configured,
    version: getInstalledVersion(),
    compatibilityVersion: ORRBIT_API_COMPATIBILITY_VERSION,
    registrationPolicy: installation?.registrationPolicy ?? "open",
    emailVerificationAvailable: smtpConfigured,
    passwordRecoveryAvailable: smtpConfigured,
  };
}
