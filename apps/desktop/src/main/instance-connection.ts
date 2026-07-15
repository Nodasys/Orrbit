import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { IpcMain } from "electron";
import { app } from "electron";

export interface SavedInstanceConnection {
  id: string;
  baseUrl: string;
  apiBaseUrl: string;
  instanceName: string | null;
  isLocal: boolean;
  lastConnectedAt: string | null;
}

export interface InstanceConnectionSettings {
  activeInstanceId: string | null;
  instances: SavedInstanceConnection[];
}

export const DEFAULT_INSTANCE_CONNECTION_SETTINGS: InstanceConnectionSettings = {
  activeInstanceId: null,
  instances: [],
};

const SETTINGS_FILE = () => join(app.getPath("userData"), "instance-connection.json");
let writeQueue = Promise.resolve();

export const INSTANCE_CONNECTION_CHANNELS = {
  GET: "instance-connection:get",
  SET: "instance-connection:set",
  SET_ACTIVE: "instance-connection:set-active",
  ADD: "instance-connection:add",
  REMOVE: "instance-connection:remove",
} as const;

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function sanitizeInstance(value: unknown): SavedInstanceConnection | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Partial<SavedInstanceConnection>;
  const baseUrl = asString(candidate.baseUrl);
  const apiBaseUrl = asString(candidate.apiBaseUrl);
  const id = asString(candidate.id);
  if (!id || !baseUrl || !apiBaseUrl) return null;
  return {
    id,
    baseUrl,
    apiBaseUrl,
    instanceName: typeof candidate.instanceName === "string" ? candidate.instanceName : null,
    isLocal: candidate.isLocal === true,
    lastConnectedAt: typeof candidate.lastConnectedAt === "string" ? candidate.lastConnectedAt : null,
  };
}

export function sanitizeInstanceConnectionSettings(value: unknown): InstanceConnectionSettings {
  if (!value || typeof value !== "object") return { ...DEFAULT_INSTANCE_CONNECTION_SETTINGS };
  const candidate = value as Partial<InstanceConnectionSettings>;
  const instances = Array.isArray(candidate.instances)
    ? candidate.instances.map(sanitizeInstance).filter((item): item is SavedInstanceConnection => item !== null)
    : [];
  const activeInstanceId = asString(candidate.activeInstanceId) || null;
  return {
    activeInstanceId: activeInstanceId && instances.some((item) => item.id === activeInstanceId)
      ? activeInstanceId
      : instances[0]?.id ?? null,
    instances,
  };
}

async function readSettings(): Promise<InstanceConnectionSettings> {
  try {
    return sanitizeInstanceConnectionSettings(JSON.parse(await readFile(SETTINGS_FILE(), "utf8")));
  } catch {
    return { ...DEFAULT_INSTANCE_CONNECTION_SETTINGS };
  }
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
  writeQueue = writeQueue.then(() => persist(settings), () => persist(settings));
  return writeQueue;
}

export function registerInstanceConnectionHandlers(ipcMain: IpcMain): void {
  ipcMain.handle(INSTANCE_CONNECTION_CHANNELS.GET, () => readSettings());
  ipcMain.handle(
    INSTANCE_CONNECTION_CHANNELS.SET,
    async (_event, next: InstanceConnectionSettings) => {
      const sanitized = sanitizeInstanceConnectionSettings(next);
      await queueWrite(sanitized);
      return sanitized;
    },
  );
  ipcMain.handle(
    INSTANCE_CONNECTION_CHANNELS.SET_ACTIVE,
    async (_event, instanceId: string | null) => {
      const current = await readSettings();
      const next = sanitizeInstanceConnectionSettings({
        ...current,
        activeInstanceId: instanceId,
      });
      await queueWrite(next);
      return next;
    },
  );
  ipcMain.handle(
    INSTANCE_CONNECTION_CHANNELS.ADD,
    async (_event, instance: SavedInstanceConnection) => {
      const sanitized = sanitizeInstance(instance);
      if (!sanitized) return readSettings();
      const current = await readSettings();
      const instances = [
        sanitized,
        ...current.instances.filter((item) => item.id !== sanitized.id),
      ];
      const next = sanitizeInstanceConnectionSettings({
        activeInstanceId: sanitized.id,
        instances,
      });
      await queueWrite(next);
      return next;
    },
  );
  ipcMain.handle(INSTANCE_CONNECTION_CHANNELS.REMOVE, async (_event, instanceId: string) => {
    const current = await readSettings();
    const instances = current.instances.filter((item) => item.id !== instanceId);
    const next = sanitizeInstanceConnectionSettings({
      activeInstanceId: current.activeInstanceId === instanceId ? instances[0]?.id ?? null : current.activeInstanceId,
      instances,
    });
    await queueWrite(next);
    return next;
  });
}
