import { BrowserWindow, ipcMain, powerMonitor, type IpcMainInvokeEvent } from "electron";

export const APP_ACTIVITY_CHANNELS = {
  GET: "app-activity:get",
  CHANGED: "app-activity:changed",
} as const;

export type AppActivityState =
  | "active"
  | "unfocused"
  | "hidden"
  | "minimized"
  | "system-suspended";

let systemSuspended = false;
let current: AppActivityState = "hidden";

function computeState(win: BrowserWindow | null): AppActivityState {
  if (systemSuspended) return "system-suspended";
  if (!win || win.isDestroyed()) return "hidden";
  if (win.isMinimized()) return "minimized";
  if (!win.isVisible()) return "hidden";
  if (!win.isFocused()) return "unfocused";
  return "active";
}

function publish(next: AppActivityState): void {
  if (current === next) return;
  current = next;
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) {
      win.webContents.send(APP_ACTIVITY_CHANNELS.CHANGED, next);
    }
  }
}

function refreshFromWindow(win: BrowserWindow | null): void {
  publish(computeState(win));
}

function primaryWindow(): BrowserWindow | null {
  const focused = BrowserWindow.getFocusedWindow();
  if (focused && !focused.isDestroyed()) return focused;
  return BrowserWindow.getAllWindows().find((win) => !win.isDestroyed()) ?? null;
}

/** Wire focus / visibility / power events and expose IPC for the renderer. */
export function registerAppActivityHandlers(): void {
  ipcMain.handle(APP_ACTIVITY_CHANNELS.GET, (_event: IpcMainInvokeEvent) => current);

  powerMonitor.on("suspend", () => {
    systemSuspended = true;
    refreshFromWindow(primaryWindow());
  });
  powerMonitor.on("resume", () => {
    systemSuspended = false;
    refreshFromWindow(primaryWindow());
  });
}

/** Attach lifecycle listeners to a BrowserWindow (call once per window). */
export function trackWindowActivity(win: BrowserWindow): void {
  const refresh = () => refreshFromWindow(win);
  win.on("focus", refresh);
  win.on("blur", refresh);
  win.on("show", refresh);
  win.on("hide", refresh);
  win.on("minimize", refresh);
  win.on("restore", refresh);
  win.on("maximize", refresh);
  win.on("unmaximize", refresh);
  win.on("closed", () => refreshFromWindow(primaryWindow()));
  refresh();
}

export function getAppActivityState(): AppActivityState {
  return current;
}
