/** Renderer runtime configuration. Override via VITE_* env files at the repo root. */
const API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:4000";
const SOCKET_URL = import.meta.env.VITE_SOCKET_URL ?? API_URL;

export const config = {
  apiUrl: API_URL,
  apiBase: `${API_URL}/api`,
  socketUrl: SOCKET_URL,
  backend:
    (import.meta.env.VITE_ORRBIT_BACKEND as "local" | "raspberry" | undefined) ?? "local",
};
