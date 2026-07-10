/** Renderer runtime configuration. Override via VITE_API_URL at build time. */
const API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:4000";

export const config = {
  apiUrl: API_URL,
  apiBase: `${API_URL}/api`,
  socketUrl: API_URL,
};
