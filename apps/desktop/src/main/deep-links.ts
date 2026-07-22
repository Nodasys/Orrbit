import { app, BrowserWindow } from "electron";
import {
  findDeepLink,
  parseOrrbitDeepLink,
  type DeepLinkAction,
  type DeepLinkPayload,
} from "./deep-link-url.js";

export { findDeepLink, parseOrrbitDeepLink };
export type { DeepLinkAction, DeepLinkPayload };

export const DEEP_LINK_CHANNELS = {
  RECEIVED: "orrbit:deep-link-received",
  GET_PENDING: "orrbit:deep-link-get-pending",
} as const;

let pending: DeepLinkPayload | null = null;

export function dispatchDeepLink(payload: DeepLinkPayload): void {
  const window = BrowserWindow.getAllWindows()[0];
  if (!window || window.isDestroyed() || window.webContents.isLoading()) {
    pending = payload;
    return;
  }
  window.webContents.send(DEEP_LINK_CHANNELS.RECEIVED, payload);
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
}

export function flushPendingDeepLink(window: BrowserWindow): void {
  if (!pending || window.isDestroyed()) return;
  window.webContents.send(DEEP_LINK_CHANNELS.RECEIVED, pending);
}

export function consumePendingDeepLink(): DeepLinkPayload | null {
  const payload = pending;
  pending = null;
  return payload;
}

export function registerDeepLinkProtocol(): void {
  if (process.defaultApp && process.argv[1]) {
    app.setAsDefaultProtocolClient("orrbit", process.execPath, [process.argv[1]]);
  } else {
    app.setAsDefaultProtocolClient("orrbit");
  }
}
