import { app, BrowserWindow, type IpcMain, type WebContents } from "electron";
import {
  getCachedDeveloperMode,
  readMachineSettings,
  setCachedDeveloperMode,
} from "./machine-settings.js";
import { DEVTOOLS_CHANNELS } from "./devtools-channels.js";
import {
  canOpenDevTools,
  isDevToolsShortcut,
  shouldOpenDevToolsOnStart,
} from "./devtools-policy.js";

export { DEVTOOLS_CHANNELS, shouldOpenDevToolsOnStart };

function windowFromEvent(event: Electron.IpcMainInvokeEvent): BrowserWindow | null {
  return BrowserWindow.fromWebContents(event.sender);
}

export async function openDockedDevTools(win: BrowserWindow): Promise<{
  ok: boolean;
  reason?: string;
}> {
  const settings = await readMachineSettings();
  setCachedDeveloperMode(settings.developerMode);
  if (!canOpenDevTools(settings.developerMode)) {
    return { ok: false, reason: "developer_mode_disabled" };
  }
  if (win.isDestroyed()) return { ok: false, reason: "window_destroyed" };
  win.webContents.openDevTools({ mode: "right" });
  return { ok: true };
}

export function closeDevTools(win: BrowserWindow): { ok: boolean } {
  if (win.isDestroyed()) return { ok: false };
  if (win.webContents.isDevToolsOpened()) win.webContents.closeDevTools();
  return { ok: true };
}

export function closeAllDevTools(): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed() && win.webContents.isDevToolsOpened()) {
      win.webContents.closeDevTools();
    }
  }
}

function attachGuards(contents: WebContents): void {
  contents.on("before-input-event", (event, input) => {
    if (!isDevToolsShortcut(input)) return;
    if (!getCachedDeveloperMode()) {
      event.preventDefault();
      return;
    }
    // Route toggles through docked "right" mode instead of Chromium's default undock.
    event.preventDefault();
    const win = BrowserWindow.fromWebContents(contents);
    if (!win || win.isDestroyed()) return;
    if (contents.isDevToolsOpened()) {
      contents.closeDevTools();
    } else {
      contents.openDevTools({ mode: "right" });
    }
  });

  contents.on("devtools-opened", () => {
    if (!getCachedDeveloperMode()) {
      contents.closeDevTools();
    }
  });
}

export function installDevToolsGuards(): void {
  app.on("web-contents-created", (_event, contents) => {
    attachGuards(contents);
  });
}

export function registerDevToolsHandlers(ipcMain: IpcMain): void {
  ipcMain.handle(DEVTOOLS_CHANNELS.OPEN, async (event) => {
    const win = windowFromEvent(event);
    if (!win) return { ok: false, reason: "no_window" };
    return openDockedDevTools(win);
  });

  ipcMain.handle(DEVTOOLS_CHANNELS.CLOSE, (event) => {
    const win = windowFromEvent(event);
    if (!win) return { ok: false };
    return closeDevTools(win);
  });

  ipcMain.handle(DEVTOOLS_CHANNELS.TOGGLE, async (event) => {
    const win = windowFromEvent(event);
    if (!win) return { ok: false, reason: "no_window" };
    if (win.webContents.isDevToolsOpened()) {
      return closeDevTools(win);
    }
    return openDockedDevTools(win);
  });

  ipcMain.handle(DEVTOOLS_CHANNELS.IS_OPEN, (event) => {
    const win = windowFromEvent(event);
    return { open: Boolean(win && !win.isDestroyed() && win.webContents.isDevToolsOpened()) };
  });

  ipcMain.handle(DEVTOOLS_CHANNELS.RELOAD, async (event) => {
    const settings = await readMachineSettings();
    if (!canOpenDevTools(settings.developerMode)) {
      return { ok: false, reason: "developer_mode_disabled" };
    }
    const win = windowFromEvent(event);
    if (!win || win.isDestroyed()) return { ok: false, reason: "no_window" };
    win.webContents.reload();
    return { ok: true };
  });

  ipcMain.handle(DEVTOOLS_CHANNELS.OPEN_LOGS, async () => {
    const settings = await readMachineSettings();
    if (!canOpenDevTools(settings.developerMode)) {
      return { ok: false, reason: "developer_mode_disabled" };
    }
    const { shell } = await import("electron");
    const logsPath = app.getPath("logs");
    const error = await shell.openPath(logsPath);
    return error ? { ok: false, reason: error } : { ok: true };
  });
}
