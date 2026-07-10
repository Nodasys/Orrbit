import type { IpcMain } from "electron";
import { shell } from "electron";

export const EXTERNAL_LINK_CHANNELS = {
  OPEN: "orrbit:open-external-url",
} as const;

function isSafeExternalUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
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
