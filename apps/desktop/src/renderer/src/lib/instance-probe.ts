import type { InstanceBootstrapDTO } from "@orrbit/shared";
import {
  ORRBIT_API_COMPATIBILITY_VERSION,
  ORRBIT_PRODUCT_ID,
} from "@orrbit/shared";
import { config } from "./config.js";

export type InstanceProbeErrorCode =
  | "network"
  | "timeout"
  | "server_error"
  | "not_orrbit"
  | "incompatible";

export type InstanceProbeResult =
  | { ok: true; bootstrap: InstanceBootstrapDTO }
  | { ok: false; code: InstanceProbeErrorCode; message: string; httpStatus?: number };

export interface ParsedInstanceAddress {
  baseUrl: string;
  apiBaseUrl: string;
}

const DEFAULT_TIMEOUT_MS = 8_000;

export function normalizeInstanceAddress(raw: string): ParsedInstanceAddress | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  try {
    const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
    const url = new URL(withProtocol);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (!url.hostname) return null;
    const baseUrl = `${url.protocol}//${url.host}`;
    const pathname = url.pathname.replace(/\/+$/, "");
    const apiBaseUrl = pathname.endsWith("/api")
      ? `${baseUrl}${pathname}`
      : pathname
        ? `${baseUrl}${pathname}/api`
        : `${baseUrl}/api`;
    return { baseUrl, apiBaseUrl };
  } catch {
    return null;
  }
}

function isBootstrapPayload(value: unknown): value is InstanceBootstrapDTO {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<InstanceBootstrapDTO>;
  return (
    candidate.product === ORRBIT_PRODUCT_ID &&
    typeof candidate.instanceId === "string" &&
    typeof candidate.configured === "boolean" &&
    typeof candidate.setupAllowed === "boolean" &&
    typeof candidate.version === "string" &&
    typeof candidate.compatibilityVersion === "number" &&
    (candidate.instanceName === null || typeof candidate.instanceName === "string")
  );
}

export async function probeInstance(
  apiBaseUrl: string,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<InstanceProbeResult> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${apiBaseUrl.replace(/\/+$/, "")}/instance/bootstrap`, {
      method: "GET",
      headers: {
        Accept: "application/json",
        "x-client-version": config.clientVersion,
        "x-client-platform": config.clientPlatform,
        "x-client-channel": config.clientChannel,
        "x-api-contract-version": String(config.apiContractVersion),
        "x-local-data-schema-version": String(config.localDataSchemaVersion),
        "x-client-capabilities": config.clientCapabilities.join(","),
      },
      signal: controller.signal,
    });

    if (!response.ok) {
      return {
        ok: false,
        code: response.status >= 500 ? "server_error" : "not_orrbit",
        message:
          response.status >= 500
            ? "Orrbit could not reach this instance."
            : "This address does not appear to be an Orrbit instance.",
        httpStatus: response.status,
      };
    }

    let body: unknown;
    try {
      body = await response.json();
    } catch {
      return {
        ok: false,
        code: "not_orrbit",
        message: "This address does not appear to be an Orrbit instance.",
        httpStatus: response.status,
      };
    }

    const bootstrap = (body as { bootstrap?: unknown }).bootstrap ?? body;
    if (!isBootstrapPayload(bootstrap)) {
      return {
        ok: false,
        code: "not_orrbit",
        message: "This address does not appear to be an Orrbit instance.",
        httpStatus: response.status,
      };
    }

    if (
      bootstrap.compatibilityVersion > ORRBIT_API_COMPATIBILITY_VERSION ||
      bootstrap.compatibility?.status === "backend_temporarily_incompatible"
    ) {
      return {
        ok: false,
        code: "incompatible",
        message: "This Orrbit version is not compatible with this application.",
      };
    }

    return { ok: true, bootstrap };
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      return { ok: false, code: "timeout", message: "Orrbit could not reach this instance." };
    }
    return { ok: false, code: "network", message: "Orrbit could not reach this instance." };
  } finally {
    window.clearTimeout(timer);
  }
}

export function localDiscoveryCandidates(defaultApiUrl: string): ParsedInstanceAddress[] {
  const candidates = new Set<string>();
  const add = (value: string) => {
    const parsed = normalizeInstanceAddress(value);
    if (parsed) candidates.add(parsed.apiBaseUrl);
  };

  add(defaultApiUrl);
  add("http://localhost:4000");
  add("http://127.0.0.1:4000");

  // Raspberry / LAN installs may advertise this hostname; skip it in plain local dev
  // to avoid pointless DNS failures when the host is not configured.
  if (config.backend !== "local") {
    add("http://orrbit.local:4000");
  }

  return [...candidates].map((apiBaseUrl) => ({
    baseUrl: apiBaseUrl.replace(/\/api$/, ""),
    apiBaseUrl,
  }));
}
