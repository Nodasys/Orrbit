import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { app, BrowserWindow, type IpcMain, session } from "electron";
import { MACHINE_CHANNELS } from "../ipc-channels.js";
import type { AppMetadata, MachineSettings } from "../preload/bridge-types.js";
import { DEFAULT_MACHINE_SETTINGS, sanitizeMachineSettings } from "./machine-settings-core.js";
import { trustedIpcHandler } from "./trusted-renderer.js";

export { DEFAULT_MACHINE_SETTINGS, sanitizeMachineSettings };

/** Sync cache for before-input-event guards (must decide synchronously). */
let developerModeCache = false;

export function getCachedDeveloperMode(): boolean {
  return developerModeCache;
}

export function setCachedDeveloperMode(enabled: boolean): void {
  developerModeCache = enabled;
}

const SETTINGS_FILE = () => join(app.getPath("userData"), "machine-settings.json");
let writeQueue = Promise.resolve();

export async function readMachineSettings(): Promise<MachineSettings> {
  try {
    const settings = sanitizeMachineSettings(JSON.parse(await readFile(SETTINGS_FILE(), "utf8")));
    developerModeCache = settings.developerMode;
    return settings;
  } catch {
    const settings = { ...DEFAULT_MACHINE_SETTINGS };
    developerModeCache = settings.developerMode;
    return settings;
  }
}

async function persist(settings: MachineSettings): Promise<void> {
  const path = SETTINGS_FILE();
  const temporaryPath = `${path}.tmp`;
  await mkdir(dirname(path), { recursive: true });
  await writeFile(temporaryPath, JSON.stringify(settings, null, 2), {
    encoding: "utf8",
    mode: 0o600,
  });
  await rename(temporaryPath, path);
}

function queueWrite(settings: MachineSettings): Promise<void> {
  writeQueue = writeQueue.then(
    () => persist(settings),
    () => persist(settings),
  );
  return writeQueue;
}

const listeners = new Set<(settings: MachineSettings) => void>();

function broadcast(settings: MachineSettings): void {
  for (const listener of listeners) listener(settings);
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(MACHINE_CHANNELS.CHANGED, settings);
  }
}

export function onMachineSettingsChanged(
  listener: (settings: MachineSettings) => void,
): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export async function updateMachineSettings(
  patch: Partial<MachineSettings>,
): Promise<MachineSettings> {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) {
    throw new Error("Invalid machine settings patch");
  }
  const current = await readMachineSettings();
  const next = sanitizeMachineSettings({ ...current, ...patch });
  developerModeCache = next.developerMode;
  await queueWrite(next);
  broadcast(next);
  return next;
}

export function registerMachineSettingsHandlers(
  ipcMain: IpcMain,
  getWindow: () => BrowserWindow | null,
): void {
  const guard = <A extends unknown[], R>(
    handler: (event: Electron.IpcMainInvokeEvent, ...args: A) => R,
  ) => trustedIpcHandler(getWindow, handler);

  ipcMain.handle(
    MACHINE_CHANNELS.GET,
    guard(() => readMachineSettings()),
  );
  ipcMain.handle(
    MACHINE_CHANNELS.SET,
    guard(async (_event, patch: Partial<MachineSettings>) => {
      const current = await readMachineSettings();
      const next = await updateMachineSettings(patch);
      if (current.developerMode && !next.developerMode) {
        const { closeAllDevTools } = await import("./devtools.js");
        closeAllDevTools();
      }
      return next;
    }),
  );
  ipcMain.handle(
    MACHINE_CHANNELS.RESET,
    guard(async () => {
      const next = { ...DEFAULT_MACHINE_SETTINGS };
      developerModeCache = next.developerMode;
      await queueWrite(next);
      broadcast(next);
      const { closeAllDevTools } = await import("./devtools.js");
      closeAllDevTools();
      return next;
    }),
  );
  ipcMain.handle(
    MACHINE_CHANNELS.CLEAR_CACHE,
    guard(async () => {
      await session.defaultSession.clearCache();
    }),
  );
  ipcMain.handle(
    MACHINE_CHANNELS.METADATA,
    guard(
      (): AppMetadata => ({
        name: app.getName(),
        version: app.getVersion(),
        electronVersion: process.versions.electron,
        platform: process.platform,
        isPackaged: app.isPackaged,
      }),
    ),
  );
}
