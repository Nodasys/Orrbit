import { BrowserWindow, ipcMain, powerMonitor, type IpcMainInvokeEvent } from "electron";
import { APP_ACTIVITY_CHANNELS, type AppActivityState } from "../ipc-channels.js";
import type { ResourcePolicy } from "../preload/bridge-types.js";
import { getRecoveryStatus } from "./app-recovery.js";
import {
  onMachineSettingsChanged,
  readMachineSettings,
} from "./machine-settings.js";
import { deriveResourcePolicy } from "./resource-policy.js";

let systemSuspended = false;
let current: AppActivityState = "hidden";
let onBattery = false;
let energySaver = false;
let screenLocked = false;

export function isScreenLocked(): boolean {
  return screenLocked;
}
let limitedNetwork = false;
let offline = false;
let currentPolicy: ResourcePolicy | null = null;
let registered = false;
let stopSettings: (() => void) | null = null;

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
  void refreshPolicy();
}

async function refreshPolicy(): Promise<void> {
  const settings = await readMachineSettings();
  const next = deriveResourcePolicy({
    activity: current,
    onBattery,
    energySaver,
    screenLocked,
    limitedNetwork,
    offline,
    safeMode: getRecoveryStatus().safeMode,
    adaptive: settings.adaptiveResourceUsage,
    reduceData: settings.reduceDataOnLimitedConnections,
    pauseBackgroundAnimation: settings.pauseAnimatedMediaInBackground,
    reduceAnimationOnBattery: settings.reduceAnimationsOnBattery,
  });
  if (currentPolicy && JSON.stringify(currentPolicy) === JSON.stringify(next)) return;
  currentPolicy = next;
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(APP_ACTIVITY_CHANNELS.POLICY_CHANGED, next);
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
  if (registered) return;
  registered = true;
  ipcMain.handle(APP_ACTIVITY_CHANNELS.GET, (_event: IpcMainInvokeEvent) => current);
  ipcMain.handle(APP_ACTIVITY_CHANNELS.POLICY_GET, async () => {
    if (!currentPolicy) await refreshPolicy();
    return currentPolicy;
  });
  ipcMain.handle(
    APP_ACTIVITY_CHANNELS.POLICY_SET_NETWORK,
    (_event, value: { limited?: unknown; offline?: unknown }) => {
      if (
        !value ||
        typeof value.limited !== "boolean" ||
        typeof value.offline !== "boolean"
      ) {
        throw new Error("Invalid resource policy network state");
      }
      limitedNetwork = value.limited;
      offline = value.offline;
      void refreshPolicy();
      return { ok: true };
    },
  );

  powerMonitor.on("suspend", () => {
    systemSuspended = true;
    refreshFromWindow(primaryWindow());
  });
  powerMonitor.on("resume", () => {
    systemSuspended = false;
    refreshFromWindow(primaryWindow());
  });
  powerMonitor.on("on-battery", () => {
    onBattery = true;
    void refreshPolicy();
  });
  powerMonitor.on("on-ac", () => {
    onBattery = false;
    void refreshPolicy();
  });
  powerMonitor.on("lock-screen", () => {
    screenLocked = true;
    void refreshPolicy();
  });
  powerMonitor.on("unlock-screen", () => {
    screenLocked = false;
    void refreshPolicy();
  });
  (
    powerMonitor as unknown as {
      on: (
        event: "speed-limit-change",
        listener: (event: Electron.Event, limit: number) => void,
      ) => void;
    }
  ).on("speed-limit-change", (_event, limit) => {
    energySaver = limit < 100;
    void refreshPolicy();
  });
  onBattery = powerMonitor.isOnBatteryPower();
  stopSettings = onMachineSettingsChanged(() => void refreshPolicy());
  void refreshPolicy();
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

export function disposeAppActivityHandlers(): void {
  stopSettings?.();
  stopSettings = null;
}
