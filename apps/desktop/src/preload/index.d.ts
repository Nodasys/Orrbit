import type { UserDTO, AuthTokensDTO } from "@orrbit/shared";
import type {
  AppMetadata,
  DesktopInstallBehavior,
  DesktopUpdateChannel,
  DesktopUpdateEvent,
  DesktopUpdateHistoryEntry,
  DesktopUpdatePreferences,
  DesktopUpdateStatus,
  DeepLinkPayload,
  DesktopNativeAction,
  DesktopRendererState,
  InstanceConnectionSettings,
  MachineSettings,
  SavedInstanceConnection,
} from "./bridge-types.js";

/** Session payload persisted by the main process. */
export interface OrrbitSession {
  user: UserDTO;
  tokens: AuthTokensDTO;
  sessionId: string;
}

export type AppActivityState =
  | "active"
  | "unfocused"
  | "hidden"
  | "minimized"
  | "system-suspended";

export interface OrrbitBridgeApi {
  platform: NodeJS.Platform;
  openExternalUrl: (url: string) => Promise<{ ok: boolean }>;
  session: {
    get: () => Promise<OrrbitSession | null>;
    set: (data: OrrbitSession) => Promise<void>;
    clear: () => Promise<void>;
  };
  settings: {
    get: () => Promise<MachineSettings>;
    set: (patch: Partial<MachineSettings>) => Promise<MachineSettings>;
    reset: () => Promise<MachineSettings>;
    subscribe: (listener: (settings: MachineSettings) => void) => () => void;
  };
  desktop: {
    setState: (state: DesktopRendererState) => Promise<DesktopRendererState>;
    requestAttention: (payload: {
      important: boolean;
      muted: boolean;
    }) => Promise<{ ok: boolean }>;
    setTransferProgress: (
      id: string,
      progress: {
        transferred: number;
        total: number;
        state: "normal" | "paused" | "error";
      } | null,
    ) => Promise<{ ok: boolean }>;
    onAction: (listener: (action: DesktopNativeAction) => void) => () => void;
  };
  instance: {
    getConnection: () => Promise<InstanceConnectionSettings>;
    setConnection: (settings: InstanceConnectionSettings) => Promise<InstanceConnectionSettings>;
    setActive: (instanceId: string | null) => Promise<InstanceConnectionSettings>;
    add: (instance: SavedInstanceConnection) => Promise<InstanceConnectionSettings>;
    remove: (instanceId: string) => Promise<InstanceConnectionSettings>;
  };
  app: {
    metadata: () => Promise<AppMetadata>;
    clearCache: () => Promise<void>;
  };
  updates?: {
    getStatus: () => Promise<DesktopUpdateStatus>;
    setChannel: (channel: DesktopUpdateChannel) => Promise<DesktopUpdateStatus>;
    setPreferences: (
      patch: Partial<DesktopUpdatePreferences>,
    ) => Promise<DesktopUpdateStatus>;
    check: () => Promise<DesktopUpdateStatus>;
    download: () => Promise<DesktopUpdateStatus>;
    install: () => Promise<DesktopUpdateStatus>;
    scheduleInstall: (mode: DesktopInstallBehavior) => Promise<DesktopUpdateStatus>;
    snooze: () => Promise<DesktopUpdateStatus>;
    relaunch: () => Promise<{ ok: boolean }>;
    getHistory: () => Promise<DesktopUpdateHistoryEntry[]>;
    setContext: (patch: {
      composing?: boolean;
      transferring?: boolean;
      inCall?: boolean;
      criticalOperation?: boolean;
      instanceUpdateActive?: boolean;
    }) => Promise<{ ok: boolean }>;
    setNetwork: (patch: { metered?: boolean }) => Promise<{ ok: boolean }>;
    onProgress: (listener: (status: DesktopUpdateStatus) => void) => () => void;
    onEvent: (listener: (event: DesktopUpdateEvent) => void) => () => void;
  };
  developer: {
    openDevTools: () => Promise<{ ok: boolean; reason?: string }>;
    closeDevTools: () => Promise<{ ok: boolean }>;
    toggleDevTools: () => Promise<{ ok: boolean; reason?: string }>;
    isDevToolsOpen: () => Promise<{ open: boolean }>;
    reload: () => Promise<{ ok: boolean; reason?: string }>;
    openLogsFolder: () => Promise<{ ok: boolean; reason?: string }>;
  };
  presence: {
    getSystemIdleTime: () => Promise<number>;
  };
  activity?: {
    get: () => Promise<AppActivityState>;
    subscribe: (listener: (state: AppActivityState) => void) => () => void;
  };
  shell: {
    openExternalUrl: (url: string) => Promise<{ ok: boolean }>;
  };
  deepLinks: {
    getPending: () => Promise<DeepLinkPayload | null>;
    subscribe: (listener: (payload: DeepLinkPayload) => void) => () => void;
  };
  notifications?: {
    setBadge: (payload: {
      hasUnread: boolean;
      importantCount: number;
    }) => Promise<{ ok: boolean }>;
    showDesktop: (payload: {
      title: string;
      body: string;
      notificationId: string;
      silent?: boolean;
    }) => Promise<{ ok: boolean; reason?: string }>;
    onClick: (listener: (payload: { notificationId: string }) => void) => () => void;
    isWindowFocused?: () => boolean;
  };
}

declare global {
  interface Window {
    orrbit: OrrbitBridgeApi;
  }
}

export {};
