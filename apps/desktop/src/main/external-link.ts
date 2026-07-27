import type { IpcMain } from "electron";
import { shell } from "electron";
import { EXTERNAL_LINK_CHANNELS } from "../ipc-channels.js";
import { isSafeExternalUrl } from "./url-safety.js";

export { isSafeExternalUrl };

export function registerExternalLinkHandlers(ipcMain: IpcMain): void {
  ipcMain.handle(EXTERNAL_LINK_CHANNELS.OPEN, (_event, url: unknown) => {
    if (typeof url !== "string" || !isSafeExternalUrl(url)) {
      return { ok: false };
    }
    void shell.openExternal(url);
    return { ok: true };
  });
}
