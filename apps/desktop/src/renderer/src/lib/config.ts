/** Renderer runtime configuration. Override via VITE_* env files at the repo root. */
const DEFAULT_API_URL = (import.meta.env.VITE_API_URL ?? "http://localhost:4000").replace(/\/+$/, "");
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
    (import.meta.env.VITE_ORRBIT_BACKEND as "local" | "raspberry" | undefined) ?? "local",
};
