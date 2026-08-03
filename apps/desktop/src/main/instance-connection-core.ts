import { normalizeInstanceUrl } from "@orrbit/shared";

/**
 * How a saved instance entered the configuration:
 * - "user": explicitly selected through the connect UI. The only origin allowed
 *   to keep a loopback instance active in a packaged build.
 * - "default": silently migrated from the packaged build default.
 * - "legacy": imported from a schema v1 file that predates origin tracking.
 */
export type InstanceOrigin = "user" | "default" | "legacy";

export interface SavedInstanceConnection {
  id: string;
  baseUrl: string;
  apiBaseUrl: string;
  instanceName: string | null;
  isLocal: boolean;
  origin: InstanceOrigin;
  lastConnectedAt: string | null;
}

export const INSTANCE_CONNECTION_SCHEMA_VERSION = 2;

export interface InstanceConnectionSettings {
  schemaVersion: typeof INSTANCE_CONNECTION_SCHEMA_VERSION;
  activeInstanceId: string | null;
  instances: SavedInstanceConnection[];
}

export const DEFAULT_INSTANCE_CONNECTION_SETTINGS: InstanceConnectionSettings = {
  schemaVersion: INSTANCE_CONNECTION_SCHEMA_VERSION,
  activeInstanceId: null,
  instances: [],
};

export type InstanceHostKind = "loopback" | "private" | "public" | "invalid";

export function classifyInstanceHost(address: string): InstanceHostKind {
  try {
    const hostname = new URL(address).hostname.toLowerCase();
    if (!hostname) return "invalid";
    if (hostname === "localhost" || hostname === "::1" || hostname === "[::1]") return "loopback";
    if (/^127\./.test(hostname)) return "loopback";
    if (
      hostname.endsWith(".local") ||
      /^10\./.test(hostname) ||
      /^192\.168\./.test(hostname) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(hostname)
    ) {
      return "private";
    }
    return "public";
  } catch {
    return "invalid";
  }
}

export interface InstanceConnectionRepair {
  reason: "invalid_url" | "loopback_demoted";
  instanceId: string;
  hostname: string | null;
  origin: InstanceOrigin | null;
}

export interface RepairedInstanceConnectionSettings {
  settings: InstanceConnectionSettings;
  repairs: InstanceConnectionRepair[];
  upgraded: boolean;
}

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function asOrigin(value: unknown): InstanceOrigin | null {
  return value === "user" || value === "default" || value === "legacy" ? value : null;
}

function hostnameOf(address: string): string | null {
  try {
    return new URL(address).hostname || null;
  } catch {
    return null;
  }
}

function sanitizeInstance(
  value: unknown,
  repairs: InstanceConnectionRepair[],
): SavedInstanceConnection | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Partial<SavedInstanceConnection>;
  const id = asString(candidate.id);
  const rawBaseUrl = asString(candidate.baseUrl);
  if (!id || !rawBaseUrl) return null;

  // Strict validation: only http(s) URLs without credentials/query/hash survive.
  // Plain http is tolerated at the storage layer so legacy self-hosted entries
  // are never destroyed; production activation rules are enforced separately.
  const normalized = normalizeInstanceUrl(rawBaseUrl, true);
  if (!normalized) {
    repairs.push({
      reason: "invalid_url",
      instanceId: id,
      hostname: hostnameOf(rawBaseUrl),
      origin: asOrigin(candidate.origin),
    });
    return null;
  }

  return {
    id,
    baseUrl: normalized.baseUrl,
    apiBaseUrl: normalized.apiBaseUrl,
    instanceName: typeof candidate.instanceName === "string" ? candidate.instanceName : null,
    isLocal: classifyInstanceHost(normalized.baseUrl) !== "public",
    // Schema v1 entries carry no origin: mark them "legacy" so packaged builds
    // never treat them as an explicit user choice.
    origin: asOrigin(candidate.origin) ?? "legacy",
    lastConnectedAt:
      typeof candidate.lastConnectedAt === "string" ? candidate.lastConnectedAt : null,
  };
}

/**
 * A packaged production build must never silently talk to a loopback instance:
 * only an instance the user explicitly connected to may stay active.
 */
export function isActivationAllowed(instance: SavedInstanceConnection, packaged: boolean): boolean {
  if (!packaged) return true;
  if (classifyInstanceHost(instance.baseUrl) !== "loopback") return true;
  return instance.origin === "user";
}

/**
 * Validate, migrate and repair persisted instance connection settings.
 * Deterministic and idempotent; never deletes user-selected instances, only
 * demotes a disallowed active selection (the entry stays in the list).
 */
export function repairInstanceConnectionSettings(
  raw: unknown,
  packaged: boolean,
): RepairedInstanceConnectionSettings {
  const repairs: InstanceConnectionRepair[] = [];
  if (!raw || typeof raw !== "object") {
    return {
      settings: { ...DEFAULT_INSTANCE_CONNECTION_SETTINGS },
      repairs,
      upgraded: false,
    };
  }

  const candidate = raw as Partial<InstanceConnectionSettings> & { schemaVersion?: unknown };
  const upgraded = candidate.schemaVersion !== INSTANCE_CONNECTION_SCHEMA_VERSION;
  const instances = Array.isArray(candidate.instances)
    ? candidate.instances
        .map((item) => sanitizeInstance(item, repairs))
        .filter((item): item is SavedInstanceConnection => item !== null)
    : [];

  // An explicit null means "no instance selected" (e.g. "Use another instance")
  // and must survive restarts instead of silently re-activating an entry.
  const explicitlyCleared = candidate.activeInstanceId === null;
  const requestedId = asString(candidate.activeInstanceId) || null;
  const requested = requestedId
    ? (instances.find((item) => item.id === requestedId) ?? null)
    : null;

  let active: SavedInstanceConnection | null = null;
  if (requested && isActivationAllowed(requested, packaged)) {
    active = requested;
  } else if (!explicitlyCleared || requested) {
    active = instances.find((item) => isActivationAllowed(item, packaged)) ?? null;
  }

  if (requested && !isActivationAllowed(requested, packaged)) {
    repairs.push({
      reason: "loopback_demoted",
      instanceId: requested.id,
      hostname: hostnameOf(requested.baseUrl),
      origin: requested.origin,
    });
  }

  return {
    settings: {
      schemaVersion: INSTANCE_CONNECTION_SCHEMA_VERSION,
      activeInstanceId: active?.id ?? null,
      instances,
    },
    repairs,
    upgraded,
  };
}
