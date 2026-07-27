import { app, BrowserWindow } from "electron";
import { DEEP_LINK_CHANNELS } from "../ipc-channels.js";
import {
  findDeepLink,
  isAuthDeepLink,
  parseOrrbitDeepLink,
  type AuthDeepLinkAction,
  type DeepLinkCommand,
  type DeepLinkPayload,
} from "./deep-link-url.js";

export { findDeepLink, isAuthDeepLink, parseOrrbitDeepLink };
export type { AuthDeepLinkAction, DeepLinkCommand, DeepLinkPayload };

const PENDING_TTL_MS = 10 * 60 * 1_000;
let pending: { payload: DeepLinkPayload; expiresAt: number } | null = null;

export function dispatchDeepLink(payload: DeepLinkPayload): void {
  const window = BrowserWindow.getAllWindows()[0];
  if (!window || window.isDestroyed() || window.webContents.isLoading()) {
    pending = { payload, expiresAt: Date.now() + PENDING_TTL_MS };
    return;
  }
  window.webContents.send(DEEP_LINK_CHANNELS.RECEIVED, payload);
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
}

export function flushPendingDeepLink(window: BrowserWindow): void {
  if (!pending || window.isDestroyed()) return;
  if (pending.expiresAt <= Date.now()) {
    pending = null;
    return;
  }
  const payload = pending.payload;
  pending = null;
  window.webContents.send(DEEP_LINK_CHANNELS.RECEIVED, payload);
}

export function consumePendingDeepLink(): DeepLinkPayload | null {
  const payload = pending?.expiresAt && pending.expiresAt > Date.now()
    ? pending.payload
    : null;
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
