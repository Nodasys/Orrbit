import { contextBridge, ipcRenderer } from "electron";
import { SESSION_CHANNELS } from "../main/session-store.js";
import {
  MACHINE_CHANNELS,
} from "../main/machine-settings.js";
import { INSTANCE_CONNECTION_CHANNELS } from "../main/instance-connection.js";
import { PRESENCE_IDLE_CHANNELS } from "../main/presence-idle.js";
import { EXTERNAL_LINK_CHANNELS } from "../main/external-link.js";
import { BADGE_CHANNELS } from "../main/desktop-notifications.js";
import { DEVTOOLS_CHANNELS } from "../main/devtools-channels.js";
import { APP_ACTIVITY_CHANNELS, type AppActivityState } from "../main/app-activity.js";
import { DESKTOP_UPDATE_CHANNELS } from "../main/desktop-updates-channels.js";
import { DEEP_LINK_CHANNELS } from "../main/deep-links.js";
import { DESKTOP_INTEGRATION_CHANNELS } from "../main/desktop-integration-channels.js";
import type {
  DesktopInstallBehavior,
  DesktopUpdateChannel,
  DesktopUpdateEvent,
  DesktopUpdateHistoryEntry,
  DesktopUpdatePreferences,
  DesktopUpdateStatus,
  InstanceConnectionSettings,
  DeepLinkPayload,
  MachineSettings,
  SavedInstanceConnection,
  DesktopNativeAction,
  DesktopRendererState,
} from "./bridge-types.js";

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
    subscribe: (listener: (settings: MachineSettings) => void): (() => void) => {
      const handler = (_event: Electron.IpcRendererEvent, settings: MachineSettings) =>
        listener(settings);
      ipcRenderer.on(MACHINE_CHANNELS.CHANGED, handler);
      return () => ipcRenderer.removeListener(MACHINE_CHANNELS.CHANGED, handler);
    },
  },
  desktop: {
    setState: (state: DesktopRendererState): Promise<DesktopRendererState> =>
      ipcRenderer.invoke(DESKTOP_INTEGRATION_CHANNELS.SET_STATE, state),
    requestAttention: (payload: {
      important: boolean;
      muted: boolean;
    }): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(DESKTOP_INTEGRATION_CHANNELS.ATTENTION, payload),
    setTransferProgress: (
      id: string,
      progress: {
        transferred: number;
        total: number;
        state: "normal" | "paused" | "error";
      } | null,
    ): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(DESKTOP_INTEGRATION_CHANNELS.PROGRESS, { id, progress }),
    onAction: (listener: (action: DesktopNativeAction) => void): (() => void) => {
      const handler = (_event: Electron.IpcRendererEvent, action: DesktopNativeAction) =>
        listener(action);
      ipcRenderer.on(DESKTOP_INTEGRATION_CHANNELS.ACTION, handler);
      return () => ipcRenderer.removeListener(DESKTOP_INTEGRATION_CHANNELS.ACTION, handler);
    },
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
  updates: {
    getStatus: (): Promise<DesktopUpdateStatus> =>
      ipcRenderer.invoke(DESKTOP_UPDATE_CHANNELS.GET_STATUS),
    setChannel: (channel: DesktopUpdateChannel): Promise<DesktopUpdateStatus> =>
      ipcRenderer.invoke(DESKTOP_UPDATE_CHANNELS.SET_CHANNEL, channel),
    setPreferences: (
      patch: Partial<DesktopUpdatePreferences>,
    ): Promise<DesktopUpdateStatus> =>
      ipcRenderer.invoke(DESKTOP_UPDATE_CHANNELS.SET_PREFERENCES, patch),
    check: (): Promise<DesktopUpdateStatus> =>
      ipcRenderer.invoke(DESKTOP_UPDATE_CHANNELS.CHECK),
    download: (): Promise<DesktopUpdateStatus> =>
      ipcRenderer.invoke(DESKTOP_UPDATE_CHANNELS.DOWNLOAD),
    install: (): Promise<DesktopUpdateStatus> =>
      ipcRenderer.invoke(DESKTOP_UPDATE_CHANNELS.INSTALL),
    scheduleInstall: (mode: DesktopInstallBehavior): Promise<DesktopUpdateStatus> =>
      ipcRenderer.invoke(DESKTOP_UPDATE_CHANNELS.SCHEDULE_INSTALL, mode),
    snooze: (): Promise<DesktopUpdateStatus> =>
      ipcRenderer.invoke(DESKTOP_UPDATE_CHANNELS.SNOOZE),
    relaunch: (): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(DESKTOP_UPDATE_CHANNELS.RELAUNCH),
    getHistory: (): Promise<DesktopUpdateHistoryEntry[]> =>
      ipcRenderer.invoke(DESKTOP_UPDATE_CHANNELS.GET_HISTORY),
    setContext: (patch: {
      composing?: boolean;
      transferring?: boolean;
      inCall?: boolean;
      criticalOperation?: boolean;
      instanceUpdateActive?: boolean;
    }): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(DESKTOP_UPDATE_CHANNELS.SET_CONTEXT, patch),
    setNetwork: (patch: { metered?: boolean }): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(DESKTOP_UPDATE_CHANNELS.SET_NETWORK, patch),
    onProgress: (listener: (status: DesktopUpdateStatus) => void): (() => void) => {
      const handler = (_event: Electron.IpcRendererEvent, status: DesktopUpdateStatus) =>
        listener(status);
      ipcRenderer.on(DESKTOP_UPDATE_CHANNELS.PROGRESS, handler);
      return () => ipcRenderer.removeListener(DESKTOP_UPDATE_CHANNELS.PROGRESS, handler);
    },
    onEvent: (listener: (event: DesktopUpdateEvent) => void): (() => void) => {
      const handler = (_event: Electron.IpcRendererEvent, payload: DesktopUpdateEvent) =>
        listener(payload);
      ipcRenderer.on(DESKTOP_UPDATE_CHANNELS.EVENT, handler);
      return () => ipcRenderer.removeListener(DESKTOP_UPDATE_CHANNELS.EVENT, handler);
    },
  },
  developer: {
    openDevTools: (): Promise<{ ok: boolean; reason?: string }> =>
      ipcRenderer.invoke(DEVTOOLS_CHANNELS.OPEN),
    closeDevTools: (): Promise<{ ok: boolean }> => ipcRenderer.invoke(DEVTOOLS_CHANNELS.CLOSE),
    toggleDevTools: (): Promise<{ ok: boolean; reason?: string }> =>
      ipcRenderer.invoke(DEVTOOLS_CHANNELS.TOGGLE),
    isDevToolsOpen: (): Promise<{ open: boolean }> =>
      ipcRenderer.invoke(DEVTOOLS_CHANNELS.IS_OPEN),
    reload: (): Promise<{ ok: boolean; reason?: string }> =>
      ipcRenderer.invoke(DEVTOOLS_CHANNELS.RELOAD),
    openLogsFolder: (): Promise<{ ok: boolean; reason?: string }> =>
      ipcRenderer.invoke(DEVTOOLS_CHANNELS.OPEN_LOGS),
  },
  presence: {
    getSystemIdleTime: (): Promise<number> =>
      ipcRenderer.invoke(PRESENCE_IDLE_CHANNELS.GET_SYSTEM_IDLE_TIME),
  },
  activity: {
    get: (): Promise<AppActivityState> => ipcRenderer.invoke(APP_ACTIVITY_CHANNELS.GET),
    subscribe: (listener: (state: AppActivityState) => void): (() => void) => {
      const handler = (_event: Electron.IpcRendererEvent, state: AppActivityState) =>
        listener(state);
      ipcRenderer.on(APP_ACTIVITY_CHANNELS.CHANGED, handler);
      return () => ipcRenderer.removeListener(APP_ACTIVITY_CHANNELS.CHANGED, handler);
    },
  },
  shell: {
    openExternalUrl: (url: string): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(EXTERNAL_LINK_CHANNELS.OPEN, url),
  },
  deepLinks: {
    getPending: (): Promise<DeepLinkPayload | null> =>
      ipcRenderer.invoke(DEEP_LINK_CHANNELS.GET_PENDING),
    subscribe: (listener: (payload: DeepLinkPayload) => void): (() => void) => {
      const handler = (_event: Electron.IpcRendererEvent, payload: DeepLinkPayload) =>
        listener(payload);
      ipcRenderer.on(DEEP_LINK_CHANNELS.RECEIVED, handler);
      return () => ipcRenderer.removeListener(DEEP_LINK_CHANNELS.RECEIVED, handler);
    },
  },
  notifications: {
    setBadge: (payload: {
      hasUnread: boolean;
      importantCount: number;
    }): Promise<{ ok: boolean }> => ipcRenderer.invoke(BADGE_CHANNELS.SET, payload),
    showDesktop: (payload: {
      title: string;
      body: string;
      notificationId: string;
      silent?: boolean;
    }): Promise<{ ok: boolean; reason?: string }> =>
      ipcRenderer.invoke(BADGE_CHANNELS.NOTIFY, payload),
    onClick: (listener: (payload: { notificationId: string }) => void): (() => void) => {
      const handler = (_event: Electron.IpcRendererEvent, payload: { notificationId: string }) =>
        listener(payload);
      ipcRenderer.on(BADGE_CHANNELS.CLICK, handler);
      return () => ipcRenderer.removeListener(BADGE_CHANNELS.CLICK, handler);
    },
    isWindowFocused: (): boolean => {
      const doc = (globalThis as { document?: { hasFocus?: () => boolean } }).document;
      return doc?.hasFocus?.() ?? false;
    },
  },
};

contextBridge.exposeInMainWorld("orrbit", api);

export type OrrbitBridge = typeof api;
