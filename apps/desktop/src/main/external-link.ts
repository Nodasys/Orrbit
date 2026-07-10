import type { IpcMain } from "electron";
import { shell } from "electron";

export const EXTERNAL_LINK_CHANNELS = {
  OPEN: "orrbit:open-external-url",
} as const;

const BLOCKED_PROTOCOLS = new Set([
  "javascript:",
  "file:",
  "data:",
  "blob:",
  "vbscript:",
  "about:",
]);

function isSafeExternalUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    if (BLOCKED_PROTOCOLS.has(parsed.protocol)) return false;
    return true;
  } catch {
    return false;
  }
}

export function registerExternalLinkHandlers(ipcMain: IpcMain): void {
  ipcMain.handle(EXTERNAL_LINK_CHANNELS.OPEN, (_event, url: unknown) => {
    if (typeof url !== "string" || !isSafeExternalUrl(url)) {
      return { ok: false };
    }
    void shell.openExternal(url);
    return { ok: true };
  });
}
