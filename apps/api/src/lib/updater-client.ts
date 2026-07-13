import type {
  InstalledVersionDTO,
  UpdateAvailabilityDTO,
  UpdateConfigDTO,
  UpdateHistoryEntryDTO,
  UpdateProgressDTO,
} from "@orrbit/shared";
import { env } from "../config/env.js";

class UpdaterClientError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "UpdaterClientError";
    this.status = status;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("x-updater-internal-token", env.UPDATER_INTERNAL_TOKEN);
  if (init.body) headers.set("Content-Type", "application/json");

  let response: Response;
  try {
    response = await fetch(`${env.UPDATER_BASE_URL}${path}`, { ...init, headers });
  } catch {
    throw new UpdaterClientError(503, "Update service is unavailable");
  }

  if (!response.ok) {
    let message = response.statusText;
    try {
      const body = (await response.json()) as { error?: string };
      message = body.error ?? message;
    } catch {
      /* ignore */
    }
    throw new UpdaterClientError(response.status, message);
  }

  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export const updaterClient = {
  getVersion(): Promise<InstalledVersionDTO> {
    return request("/internal/version");
  },
  getConfig(): Promise<UpdateConfigDTO> {
    return request("/internal/config");
  },
  patchConfig(body: Partial<UpdateConfigDTO>): Promise<UpdateConfigDTO> {
    return request("/internal/config", { method: "PATCH", body: JSON.stringify(body) });
  },
  check(force = false): Promise<UpdateAvailabilityDTO> {
    const suffix = force ? "?force=true" : "";
    return request(`/internal/check${suffix}`, { method: "POST" });
  },
  getOperation(): Promise<UpdateProgressDTO> {
    return request("/internal/operation");
  },
  getAvailability(): Promise<UpdateAvailabilityDTO> {
    return request("/internal/availability");
  },
  install(targetVersion: string, channel?: string): Promise<UpdateProgressDTO> {
    return request("/internal/install", {
      method: "POST",
      body: JSON.stringify({ targetVersion, channel }),
    });
  },
  cancel(operationId: string): Promise<UpdateProgressDTO> {
    return request("/internal/cancel", {
      method: "POST",
      body: JSON.stringify({ operationId }),
    });
  },
  getHistory(limit = 50): Promise<UpdateHistoryEntryDTO[]> {
    return request(`/internal/history?limit=${limit}`);
  },
};

export { UpdaterClientError };
