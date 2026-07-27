import { config } from "./config.js";

export function offlineAccountId(userId: string): string {
  return `${encodeURIComponent(config.apiBase)}|${userId}`;
}
