import { contextBridge, ipcRenderer } from "electron";
import { SESSION_CHANNELS } from "../main/session-store.js";
import {
  MACHINE_CHANNELS,
} from "../main/machine-settings.js";
import { INSTANCE_CONNECTION_CHANNELS } from "../main/instance-connection.js";
import { PRESENCE_IDLE_CHANNELS } from "../main/presence-idle.js";
import { EXTERNAL_LINK_CHANNELS } from "../main/external-link.js";
import type { InstanceConnectionSettings, MachineSettings, SavedInstanceConnection } from "./bridge-types.js";

/**
 * Safe, minimal API surface exposed to the renderer. The renderer never gets
 * direct access to Node.js or Electron internals; only these functions.
 */
const api = {
  platform: process.platform,
  openExternalUrl: (url: string): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke(EXTERNAL_LINK_CHANNELS.OPEN, url),
  session: {
    get: () => ipcRenderer.invoke(SESSION_CHANNELS.GET),
    set: (data: unknown) => ipcRenderer.invoke(SESSION_CHANNELS.SET, data),
    clear: () => ipcRenderer.invoke(SESSION_CHANNELS.CLEAR),
  },
  settings: {
    get: (): Promise<MachineSettings> => ipcRenderer.invoke(MACHINE_CHANNELS.GET),
    set: (patch: Partial<MachineSettings>): Promise<MachineSettings> =>
      ipcRenderer.invoke(MACHINE_CHANNELS.SET, patch),
    reset: (): Promise<MachineSettings> => ipcRenderer.invoke(MACHINE_CHANNELS.RESET),
  },
  instance: {
    getConnection: (): Promise<InstanceConnectionSettings> =>
      ipcRenderer.invoke(INSTANCE_CONNECTION_CHANNELS.GET),
    setConnection: (settings: InstanceConnectionSettings): Promise<InstanceConnectionSettings> =>
      ipcRenderer.invoke(INSTANCE_CONNECTION_CHANNELS.SET, settings),
    setActive: (instanceId: string | null): Promise<InstanceConnectionSettings> =>
      ipcRenderer.invoke(INSTANCE_CONNECTION_CHANNELS.SET_ACTIVE, instanceId),
    add: (instance: SavedInstanceConnection): Promise<InstanceConnectionSettings> =>
      ipcRenderer.invoke(INSTANCE_CONNECTION_CHANNELS.ADD, instance),
    remove: (instanceId: string): Promise<InstanceConnectionSettings> =>
      ipcRenderer.invoke(INSTANCE_CONNECTION_CHANNELS.REMOVE, instanceId),
  },
  app: {
    metadata: () => ipcRenderer.invoke(MACHINE_CHANNELS.METADATA),
    clearCache: () => ipcRenderer.invoke(MACHINE_CHANNELS.CLEAR_CACHE),
  },
  presence: {
    getSystemIdleTime: (): Promise<number> =>
      ipcRenderer.invoke(PRESENCE_IDLE_CHANNELS.GET_SYSTEM_IDLE_TIME),
  },
  shell: {
    openExternalUrl: (url: string): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(EXTERNAL_LINK_CHANNELS.OPEN, url),
  },
};

contextBridge.exposeInMainWorld("orrbit", api);

export type OrrbitBridge = typeof api;
