import { app, BrowserWindow, globalShortcut, screen } from "electron";
import { GLOBAL_SHORTCUT_CHANNELS } from "../ipc-channels.js";
import type {
  GlobalShortcutStatus,
  MachineSettings,
} from "../preload/bridge-types.js";
import { onMachineSettingsChanged } from "./machine-settings.js";
import { normalizeGlobalAccelerator } from "./global-shortcut-core.js";
import { diagnosticLog } from "./diagnostics.js";

let currentAccelerator: string | null = null;
let currentStatus: GlobalShortcutStatus = {
  enabled: false,
  accelerator: "Ctrl+Alt+O",
  registered: false,
  reason: "disabled",
};
let stopSettings: (() => void) | null = null;

function publish(status: GlobalShortcutStatus): void {
  currentStatus = status;
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) {
      win.webContents.send(GLOBAL_SHORTCUT_CHANNELS.CHANGED, status);
    }
  }
}

function unregister(): void {
  if (currentAccelerator) globalShortcut.unregister(currentAccelerator);
  currentAccelerator = null;
}

function revealOnActiveDisplay(win: BrowserWindow): void {
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const bounds = win.getBounds();
  const area = display.workArea;
  const intersects =
    bounds.x < area.x + area.width &&
    bounds.x + bounds.width > area.x &&
    bounds.y < area.y + area.height &&
    bounds.y + bounds.height > area.y;
  if (!intersects) {
    win.setPosition(
      Math.round(area.x + (area.width - bounds.width) / 2),
      Math.round(area.y + (area.height - bounds.height) / 2),
    );
  }
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  win.webContents.send(GLOBAL_SHORTCUT_CHANNELS.OPEN_PALETTE);
}

function apply(settings: MachineSettings, getWindow: () => BrowserWindow): void {
  unregister();
  const accelerator = normalizeGlobalAccelerator(settings.globalShortcutAccelerator);
  if (!settings.globalShortcutEnabled) {
    publish({
      enabled: false,
      accelerator: settings.globalShortcutAccelerator,
      registered: false,
      reason: "disabled",
    });
    return;
  }
  if (!accelerator) {
    publish({
      enabled: true,
      accelerator: settings.globalShortcutAccelerator,
      registered: false,
      reason: "invalid",
    });
    return;
  }
  if (
    !app.isPackaged &&
    process.env["ORRBIT_ENABLE_GLOBAL_SHORTCUT"] !== "true"
  ) {
    publish({
      enabled: true,
      accelerator,
      registered: false,
      reason: "development_disabled",
    });
    return;
  }
  const registered = globalShortcut.register(accelerator, () =>
    revealOnActiveDisplay(getWindow()),
  );
  if (registered) currentAccelerator = accelerator;
  publish({
    enabled: true,
    accelerator,
    registered,
    reason: registered ? "registered" : "unavailable",
  });
  diagnosticLog(registered ? "info" : "warn", "global-shortcut-registration", {
    accelerator,
    registered,
  });
}

export function registerGlobalShortcut(
  settings: MachineSettings,
  getWindow: () => BrowserWindow,
): void {
  apply(settings, getWindow);
  stopSettings = onMachineSettingsChanged((next) => apply(next, getWindow));
}

export function getGlobalShortcutStatus(): GlobalShortcutStatus {
  return currentStatus;
}

export function disposeGlobalShortcut(): void {
  stopSettings?.();
  stopSettings = null;
  unregister();
}
