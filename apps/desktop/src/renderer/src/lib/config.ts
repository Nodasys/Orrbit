import {
  ORRBIT_API_COMPATIBILITY_VERSION,
  ORRBIT_DESKTOP_CAPABILITIES,
  ORRBIT_LOCAL_DATA_SCHEMA_VERSION,
} from "@orrbit/shared";

/** Renderer runtime configuration. Override via VITE_* env files at the repo root. */
const DEFAULT_API_URL = (
  import.meta.env.VITE_API_URL ?? "https://vmi3475237.contaboserver.net"
).replace(/\/+$/, "");
const DEFAULT_SOCKET_URL = (import.meta.env.VITE_SOCKET_URL ?? DEFAULT_API_URL).replace(/\/+$/, "");

let runtimeApiUrl = DEFAULT_API_URL;
let runtimeSocketUrl = DEFAULT_SOCKET_URL;

export function setRuntimeEndpoints(baseUrl: string): void {
  const normalized = baseUrl.replace(/\/+$/, "").replace(/\/api$/, "");
  runtimeApiUrl = normalized;
  runtimeSocketUrl = normalized;
}

export function resetRuntimeEndpoints(): void {
  runtimeApiUrl = DEFAULT_API_URL;
  runtimeSocketUrl = DEFAULT_SOCKET_URL;
}

export const config = {
  clientVersion: import.meta.env.VITE_APP_VERSION ?? "0.1.0",
  clientPlatform: "desktop",
  clientChannel:
    (import.meta.env.VITE_UPDATE_CHANNEL as "stable" | "beta" | "internal" | undefined) ?? "stable",
  apiContractVersion: ORRBIT_API_COMPATIBILITY_VERSION,
  localDataSchemaVersion: ORRBIT_LOCAL_DATA_SCHEMA_VERSION,
  clientCapabilities: ORRBIT_DESKTOP_CAPABILITIES,
  get apiUrl() {
    return runtimeApiUrl;
  },
  get apiBase() {
    return `${runtimeApiUrl}/api`;
  },
  get socketUrl() {
    return runtimeSocketUrl;
  },
  defaultApiUrl: DEFAULT_API_URL,
  defaultApiBase: `${DEFAULT_API_URL}/api`,
  backend:
    (import.meta.env.VITE_ORRBIT_BACKEND as "local" | "raspberry" | "remote" | undefined) ??
    "remote",
};
