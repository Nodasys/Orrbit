import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { BrowserWindow, IpcMain } from "electron";
import { app } from "electron";
import { INSTANCE_CONNECTION_CHANNELS } from "../ipc-channels.js";
import { diagnosticLog } from "./diagnostics.js";
import {
  classifyInstanceHost,
  DEFAULT_INSTANCE_CONNECTION_SETTINGS,
  type InstanceConnectionSettings,
  repairInstanceConnectionSettings,
  type SavedInstanceConnection,
} from "./instance-connection-core.js";
import { trustedIpcHandler } from "./trusted-renderer.js";
import { applyInstanceCsp } from "./csp-session.js";

export type {
  InstanceConnectionSettings,
  InstanceOrigin,
  SavedInstanceConnection,
} from "./instance-connection-core.js";
export { DEFAULT_INSTANCE_CONNECTION_SETTINGS } from "./instance-connection-core.js";

const SETTINGS_FILE = () => join(app.getPath("userData"), "instance-connection.json");
let writeQueue = Promise.resolve();

async function preserveUnreadableFile(suffix: string, contents: string): Promise<void> {
  try {
    await writeFile(`${SETTINGS_FILE()}.${suffix}`, contents, { encoding: "utf8", mode: 0o600 });
  } catch {
    // Best effort: the backup must never block startup.
  }
}

export async function readInstanceConnectionSettings(): Promise<InstanceConnectionSettings> {
  let text: string;
  try {
    text = await readFile(SETTINGS_FILE(), "utf8");
  } catch {
    return { ...DEFAULT_INSTANCE_CONNECTION_SETTINGS };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    // Keep the corrupt payload for diagnostics instead of silently erasing it.
    await preserveUnreadableFile("corrupt", text);
    diagnosticLog("warn", "instance-config-corrupt", { packaged: app.isPackaged });
    return { ...DEFAULT_INSTANCE_CONNECTION_SETTINGS };
  }

  const { settings, repairs, upgraded } = repairInstanceConnectionSettings(parsed, app.isPackaged);
  if (repairs.length > 0 || upgraded) {
    await preserveUnreadableFile("backup", text);
    await queueWrite(settings);
    diagnosticLog("info", "instance-config-repaired", {
      packaged: app.isPackaged,
      upgraded,
      repairs,
    });
  }
  return settings;
}

async function persist(settings: InstanceConnectionSettings): Promise<void> {
  const path = SETTINGS_FILE();
  const temporaryPath = `${path}.tmp`;
  await mkdir(dirname(path), { recursive: true });
  await writeFile(temporaryPath, JSON.stringify(settings, null, 2), {
    encoding: "utf8",
    mode: 0o600,
  });
  await rename(temporaryPath, path);
}

function queueWrite(settings: InstanceConnectionSettings): Promise<void> {
  writeQueue = writeQueue.then(
    () => persist(settings),
    () => persist(settings),
  );
  return writeQueue;
}

function sanitizeSettingsInput(value: unknown): InstanceConnectionSettings {
  return repairInstanceConnectionSettings(value, app.isPackaged).settings;
}

function activeSummary(settings: InstanceConnectionSettings): Record<string, unknown> {
  const active = settings.instances.find((item) => item.id === settings.activeInstanceId) ?? null;
  return {
    packaged: app.isPackaged,
    schemaVersion: settings.schemaVersion,
    instanceCount: settings.instances.length,
    activeOrigin: active?.origin ?? null,
    activeHostKind: active ? classifyInstanceHost(active.baseUrl) : null,
    activeHostname: active ? new URL(active.baseUrl).hostname : null,
  };
}

export function registerInstanceConnectionHandlers(
  ipcMain: IpcMain,
  getWindow: () => BrowserWindow | null,
): void {
  const guard = <A extends unknown[], R>(
    handler: (event: Electron.IpcMainInvokeEvent, ...args: A) => R,
  ) => trustedIpcHandler(getWindow, handler);

  const syncCsp = (settings: InstanceConnectionSettings) => {
    const active = settings.instances.find((item) => item.id === settings.activeInstanceId);
    applyInstanceCsp(active?.apiBaseUrl ?? null);
  };

  ipcMain.handle(
    INSTANCE_CONNECTION_CHANNELS.GET,
    guard(async () => {
      const settings = await readInstanceConnectionSettings();
      syncCsp(settings);
      diagnosticLog("info", "instance-config-loaded", activeSummary(settings));
      return settings;
    }),
  );
  ipcMain.handle(
    INSTANCE_CONNECTION_CHANNELS.SET,
    guard(async (_event, next: InstanceConnectionSettings) => {
      const sanitized = sanitizeSettingsInput(next);
      await queueWrite(sanitized);
      syncCsp(sanitized);
      return sanitized;
    }),
  );
  ipcMain.handle(
    INSTANCE_CONNECTION_CHANNELS.SET_ACTIVE,
    guard(async (_event, instanceId: string | null) => {
      const current = await readInstanceConnectionSettings();
      const next = sanitizeSettingsInput({
        ...current,
        activeInstanceId: instanceId,
      });
      await queueWrite(next);
      syncCsp(next);
      return next;
    }),
  );
  ipcMain.handle(
    INSTANCE_CONNECTION_CHANNELS.ADD,
    guard(async (_event, instance: SavedInstanceConnection) => {
      const current = await readInstanceConnectionSettings();
      const incoming = repairInstanceConnectionSettings(
        { activeInstanceId: instance?.id ?? null, instances: [instance] },
        app.isPackaged,
      );
      if (incoming.settings.instances.length === 0) return current;
      const existing = current.instances.find((item) => item.id === instance?.id) ?? null;
      const next = sanitizeSettingsInput({
        activeInstanceId: instance?.id ?? null,
        instances: [
          { ...instance, origin: existing?.origin ?? instance?.origin ?? "user" },
          ...current.instances.filter((item) => item.id !== instance?.id),
        ],
      });
      await queueWrite(next);
      syncCsp(next);
      return next;
    }),
  );
  ipcMain.handle(
    INSTANCE_CONNECTION_CHANNELS.REMOVE,
    guard(async (_event, instanceId: string) => {
      const current = await readInstanceConnectionSettings();
      const instances = current.instances.filter((item) => item.id !== instanceId);
      const next = sanitizeSettingsInput({
        activeInstanceId:
          current.activeInstanceId === instanceId
            ? (instances[0]?.id ?? null)
            : current.activeInstanceId,
        instances,
      });
      await queueWrite(next);
      syncCsp(next);
      return next;
    }),
  );
}
