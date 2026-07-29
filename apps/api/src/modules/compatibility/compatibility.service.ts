import {
  CLIENT_CAPABILITIES,
  ORRBIT_API_COMPATIBILITY_VERSION,
  ORRBIT_LOCAL_DATA_SCHEMA_VERSION,
  ORRBIT_MIN_API_COMPATIBILITY_VERSION,
  compareSemVerStrings,
  type ClientCapability,
  type ClientCompatibilityDescriptor,
  type CompatibilityDTO,
} from "@orrbit/shared";
import { env } from "../../config/env.js";
import { AppError, ForbiddenError } from "../../lib/errors.js";
import { getInstalledVersion } from "../../lib/version.js";
import { isFeatureEnabled } from "../feature-flags/feature-flag.service.js";

type HeaderValue = string | string[] | undefined;

const requiredCapabilities: ClientCapability[] = [
  CLIENT_CAPABILITIES.ENCRYPTION_AES_GCM_V1,
  CLIENT_CAPABILITIES.ATTACHMENT_FORMAT_V1,
];

function first(value: HeaderValue): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function boundedInteger(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 && parsed <= 10_000
    ? parsed
    : fallback;
}

export function clientDescriptorFromHeaders(headers: Record<string, HeaderValue>): ClientCompatibilityDescriptor {
  const known = new Set(Object.values(CLIENT_CAPABILITIES));
  const capabilities = (first(headers["x-client-capabilities"]) ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter((item): item is ClientCapability => known.has(item as ClientCapability));
  const channel = first(headers["x-client-channel"]);
  return {
    clientVersion: (first(headers["x-client-version"]) ?? "0.0.0").slice(0, 40),
    platform: (first(headers["x-client-platform"]) ?? "unknown").slice(0, 40),
    channel:
      channel === "beta" || channel === "internal" ? channel : "stable",
    apiContractVersion: boundedInteger(
      first(headers["x-api-contract-version"]),
      ORRBIT_API_COMPATIBILITY_VERSION,
    ),
    localDataSchemaVersion: boundedInteger(
      first(headers["x-local-data-schema-version"]),
      ORRBIT_LOCAL_DATA_SCHEMA_VERSION,
    ),
    capabilities: [...new Set(capabilities)],
  };
}

export async function evaluateCompatibility(
  descriptor: ClientCompatibilityDescriptor,
): Promise<CompatibilityDTO> {
  const backendVersion = getInstalledVersion();
  const missingCapabilities = requiredCapabilities.filter(
    (required) => !descriptor.capabilities.includes(required),
  );
  const base = {
    backendVersion,
    apiContractVersion: ORRBIT_API_COMPATIBILITY_VERSION,
    minimumApiContractVersion: ORRBIT_MIN_API_COMPATIBILITY_VERSION,
    minimumClientVersion: env.MIN_SUPPORTED_CLIENT_VERSION,
    recommendedClientVersion: env.RECOMMENDED_CLIENT_VERSION,
    requiredCapabilities,
    missingCapabilities,
    deprecatedFeatures: [] as CompatibilityDTO["deprecatedFeatures"],
    restrictions: [] as string[],
    evaluatedAt: new Date().toISOString(),
  };

  const backendAvailable = await isFeatureEnabled("backendCompatibility", {
    backendVersion,
    platform: descriptor.platform,
    channel: descriptor.channel,
    clientVersion: descriptor.clientVersion,
    capabilities: descriptor.capabilities,
  });
  if (
    !backendAvailable ||
    descriptor.apiContractVersion > ORRBIT_API_COMPATIBILITY_VERSION
  ) {
    return {
      ...base,
      status: "backend_temporarily_incompatible",
      message:
        "This backend cannot safely serve this client contract right now. Retry after the deployment or rollback completes.",
      restrictions: ["writes", "realtime_mutations"],
    };
  }
  if (
    descriptor.apiContractVersion < ORRBIT_MIN_API_COMPATIBILITY_VERSION ||
    (compareSemVerStrings(
      descriptor.clientVersion,
      env.MIN_SUPPORTED_CLIENT_VERSION,
    ) ?? -1) < 0
  ) {
    return {
      ...base,
      status: "update_required",
      message:
        "This Orrbit client is no longer supported. Update to continue; local drafts and queued messages remain on this device.",
      restrictions: ["writes", "realtime", "new_sessions"],
    };
  }
  if (missingCapabilities.length > 0) {
    return {
      ...base,
      status: "restricted",
      message:
        "This client is supported with reduced functionality because required capabilities are unavailable.",
      restrictions: missingCapabilities.map((item) => `capability:${item}`),
    };
  }
  if (
    (compareSemVerStrings(
      descriptor.clientVersion,
      env.RECOMMENDED_CLIENT_VERSION,
    ) ?? -1) < 0
  ) {
    return {
      ...base,
      status: "upgrade_recommended",
      message:
        "This client remains supported, but an update is recommended for the latest fixes and capabilities.",
    };
  }
  return {
    ...base,
    status: "fully_supported",
    message: "This client and backend are fully compatible.",
  };
}

export async function compatibilityFromHeaders(
  headers: Record<string, HeaderValue>,
): Promise<CompatibilityDTO> {
  return evaluateCompatibility(clientDescriptorFromHeaders(headers));
}

export async function assertClientWritesCompatible(
  headers: Record<string, HeaderValue>,
): Promise<void> {
  if (!first(headers["x-client-version"])) return;
  const compatibility = await compatibilityFromHeaders(headers);
  if (compatibility.status === "update_required") {
    throw new AppError(426, "CLIENT_UPDATE_REQUIRED", compatibility.message);
  }
  if (compatibility.status === "backend_temporarily_incompatible") {
    throw new AppError(503, "BACKEND_INCOMPATIBLE", compatibility.message);
  }
}

export function assertClientCapability(
  headers: Record<string, HeaderValue>,
  capability: ClientCapability,
): void {
  const descriptor = clientDescriptorFromHeaders(headers);
  if (
    first(headers["x-client-version"]) &&
    !descriptor.capabilities.includes(capability)
  ) {
    throw new ForbiddenError(`Client capability required: ${capability}`);
  }
}

/**
 * Security-sensitive endpoints require an explicit capability declaration.
 * Versionless legacy callers are intentionally not grandfathered in.
 */
export function assertExplicitClientCapabilities(
  headers: Record<string, HeaderValue>,
  capabilities: readonly ClientCapability[],
): void {
  if (!first(headers["x-client-version"])) {
    throw new ForbiddenError("Explicit client identity is required");
  }
  const descriptor = clientDescriptorFromHeaders(headers);
  const missing = capabilities.filter(
    (capability) => !descriptor.capabilities.includes(capability),
  );
  if (missing.length > 0) {
    throw new ForbiddenError(
      `Client capabilities required: ${missing.join(", ")}`,
    );
  }
}
