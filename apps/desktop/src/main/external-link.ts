import type { BrowserWindow, IpcMain, IpcMainInvokeEvent } from "electron";
import { shell } from "electron";
import { EXTERNAL_LINK_CHANNELS } from "../ipc-channels.js";
import { requireTrustedRenderer } from "./trusted-renderer.js";
import { isSafeExternalUrl } from "./url-safety.js";

export { isSafeExternalUrl };

export function registerExternalLinkHandlers(
  ipcMain: IpcMain,
  getWindow: () => BrowserWindow | null,
): void {
  ipcMain.handle(EXTERNAL_LINK_CHANNELS.OPEN, (event: IpcMainInvokeEvent, url: unknown) => {
    requireTrustedRenderer(event, getWindow);
    if (typeof url !== "string" || !isSafeExternalUrl(url)) {
      return { ok: false };
    }
    void shell.openExternal(url);
    return { ok: true };
  });
}
