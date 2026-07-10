import { contextBridge, ipcRenderer } from "electron";
import { SESSION_CHANNELS } from "../main/session-store.js";
import {
  MACHINE_CHANNELS,
} from "../main/machine-settings.js";
import type { MachineSettings } from "./bridge-types.js";

/**
 * Safe, minimal API surface exposed to the renderer. The renderer never gets
 * direct access to Node.js or Electron internals; only these functions.
 */
const api = {
  platform: process.platform,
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
  app: {
    metadata: () => ipcRenderer.invoke(MACHINE_CHANNELS.METADATA),
    clearCache: () => ipcRenderer.invoke(MACHINE_CHANNELS.CLEAR_CACHE),
  },
};

contextBridge.exposeInMainWorld("orrbit", api);

export type OrrbitBridge = typeof api;
