import { contextBridge, ipcRenderer, webUtils } from "electron";
import {
  APP_ACTIVITY_CHANNELS,
  type AppActivityState,
  BADGE_CHANNELS,
  DEEP_LINK_CHANNELS,
  DESKTOP_HEALTH_CHANNELS,
  DIAGNOSTICS_CHANNELS,
  E2EE_CHANNELS,
  EXTERNAL_LINK_CHANNELS,
  GLOBAL_SHORTCUT_CHANNELS,
  INSTANCE_CONNECTION_CHANNELS,
  LOCAL_CORE_CHANNELS,
  MACHINE_CHANNELS,
  MEDIA_CHANNELS,
  NOW_PLAYING_CHANNELS,
  OFFLINE_CHANNELS,
  PRESENCE_IDLE_CHANNELS,
  RECOVERY_CHANNELS,
  SESSION_CHANNELS,
} from "../ipc-channels.js";
import { DESKTOP_INTEGRATION_CHANNELS } from "../main/desktop-integration-channels.js";
import { DESKTOP_UPDATE_CHANNELS } from "../main/desktop-updates-channels.js";
import { DEVTOOLS_CHANNELS } from "../main/devtools-channels.js";
import type {
  CrashReportConsent,
  DeepLinkCommand,
  DeepLinkPayload,
  DesktopHealthStatus,
  DesktopInstallBehavior,
  DesktopNativeAction,
  DesktopRendererState,
  DesktopUpdateChannel,
  DesktopUpdateEvent,
  DesktopUpdateHistoryEntry,
  DesktopUpdatePreferences,
  DesktopUpdateStatus,
  DiagnosticRepairAction,
  DiagnosticReport,
  DiagnosticsSnapshot,
  DisplayMediaSource,
  E2eeFoundationStatus,
  GlobalShortcutStatus,
  InstanceConnectionSettings,
  LocalCacheEntry,
  LocalCoreAccount,
  LocalCoreStatus,
  LocalIndexMessage,
  LocalSearchQuery,
  LocalSearchResult,
  MachineSettings,
  NowPlayingState,
  OfflineAccountState,
  OfflineAttachmentPlaceholder,
  OfflineCacheRecord,
  OfflineDraftRecord,
  OfflineOutboxRecord,
  RecoveryStatus,
  ResourcePolicy,
  SavedInstanceConnection,
  StartupDiagnosticEvent,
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
    restore: () => ipcRenderer.invoke(SESSION_CHANNELS.RESTORE),
    login: (input: unknown) => ipcRenderer.invoke(SESSION_CHANNELS.LOGIN, input),
    login2fa: (input: unknown) => ipcRenderer.invoke(SESSION_CHANNELS.LOGIN_2FA, input),
    register: (input: unknown) => ipcRenderer.invoke(SESSION_CHANNELS.REGISTER, input),
    installAdministrator: (input: unknown) =>
      ipcRenderer.invoke(SESSION_CHANNELS.INSTALL_ADMIN, input),
    refresh: () => ipcRenderer.invoke(SESSION_CHANNELS.REFRESH),
    updateUser: (user: unknown) => ipcRenderer.invoke(SESSION_CHANNELS.UPDATE_USER, user),
    logout: () => ipcRenderer.invoke(SESSION_CHANNELS.LOGOUT),
    clear: () => ipcRenderer.invoke(SESSION_CHANNELS.CLEAR),
  },
  recovery: {
    get: (): Promise<RecoveryStatus> => ipcRenderer.invoke(RECOVERY_CHANNELS.GET),
    markHealthy: (context: {
      activeView: string;
      route: string;
      selection: { kind: "channel" | "conversation" | "dm"; id: string | null } | null;
    }): Promise<RecoveryStatus> => ipcRenderer.invoke(RECOVERY_CHANNELS.HEALTHY, context),
    saveContext: (context: {
      activeView: string;
      route: string;
      selection: { kind: "channel" | "conversation" | "dm"; id: string | null } | null;
    }): Promise<RecoveryStatus> => ipcRenderer.invoke(RECOVERY_CHANNELS.SAVE_CONTEXT, context),
    repairCaches: (): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(RECOVERY_CHANNELS.REPAIR_CACHES),
    restartSafe: (): Promise<void> => ipcRenderer.invoke(RECOVERY_CHANNELS.RESTART_SAFE),
    restartSafeOnce: (): Promise<void> => ipcRenderer.invoke(RECOVERY_CHANNELS.RESTART_SAFE_ONCE),
    restartNormal: (): Promise<void> => ipcRenderer.invoke(RECOVERY_CHANNELS.RESTART_NORMAL),
    quit: (): Promise<void> => ipcRenderer.invoke(RECOVERY_CHANNELS.QUIT),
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
  media: {
    listDisplaySources: (): Promise<DisplayMediaSource[]> =>
      ipcRenderer.invoke(MEDIA_CHANNELS.LIST_DISPLAY_SOURCES),
    selectDisplaySource: (
      id: string,
      shareAudio: boolean,
    ): Promise<{ ok: true; generation: number }> =>
      ipcRenderer.invoke(MEDIA_CHANNELS.SELECT_DISPLAY_SOURCE, { id, shareAudio }),
    clearDisplaySource: (): Promise<{ ok: true }> =>
      ipcRenderer.invoke(MEDIA_CHANNELS.CLEAR_DISPLAY_SOURCE),
  },
  offline: {
    load: (accountId: string): Promise<OfflineAccountState> =>
      ipcRenderer.invoke(OFFLINE_CHANNELS.LOAD, accountId),
    putDraft: (record: OfflineDraftRecord): Promise<void> =>
      ipcRenderer.invoke(OFFLINE_CHANNELS.PUT_DRAFT, record),
    deleteDraft: (accountId: string, key: string): Promise<void> =>
      ipcRenderer.invoke(OFFLINE_CHANNELS.DELETE_DRAFT, { accountId, key }),
    putOutbox: (record: OfflineOutboxRecord): Promise<void> =>
      ipcRenderer.invoke(OFFLINE_CHANNELS.PUT_OUTBOX, record),
    deleteOutbox: (accountId: string, clientMessageId: string): Promise<void> =>
      ipcRenderer.invoke(OFFLINE_CHANNELS.DELETE_OUTBOX, { accountId, clientMessageId }),
    putCache: (record: OfflineCacheRecord): Promise<void> =>
      ipcRenderer.invoke(OFFLINE_CHANNELS.PUT_CACHE, record),
    clearCache: (accountId: string): Promise<void> =>
      ipcRenderer.invoke(OFFLINE_CHANNELS.CLEAR_CACHE, accountId),
    clearAccount: (accountId: string): Promise<void> =>
      ipcRenderer.invoke(OFFLINE_CHANNELS.CLEAR_ACCOUNT, accountId),
    stageFile: (accountId: string, file: File): Promise<OfflineAttachmentPlaceholder> =>
      ipcRenderer.invoke(OFFLINE_CHANNELS.STAGE_FILE, {
        accountId,
        sourcePath: webUtils.getPathForFile(file),
        name: file.name,
        size: file.size,
        type: file.type,
      }),
    readFile: (
      accountId: string,
      id: string,
    ): Promise<{
      id: string;
      name: string;
      size: number;
      type: string;
      data: Uint8Array;
    }> => ipcRenderer.invoke(OFFLINE_CHANNELS.READ_FILE, { accountId, id }),
    deleteFile: (accountId: string, id: string): Promise<void> =>
      ipcRenderer.invoke(OFFLINE_CHANNELS.DELETE_FILE, { accountId, id }),
  },
  desktop: {
    setState: (state: DesktopRendererState): Promise<DesktopRendererState> =>
      ipcRenderer.invoke(DESKTOP_INTEGRATION_CHANNELS.SET_STATE, state),
    requestAttention: (payload: { important: boolean; muted: boolean }): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(DESKTOP_INTEGRATION_CHANNELS.ATTENTION, payload),
    setTitleBarColors: (colors: { color: string; symbolColor: string }): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(DESKTOP_INTEGRATION_CHANNELS.TITLE_BAR, colors),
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
  diagnostics: {
    get: (): Promise<DiagnosticsSnapshot> => ipcRenderer.invoke(DIAGNOSTICS_CHANNELS.GET),
    previewReport: (renderer: unknown): Promise<DiagnosticReport> =>
      ipcRenderer.invoke(DIAGNOSTICS_CHANNELS.PREVIEW_REPORT, renderer),
    exportReport: (renderer: unknown): Promise<{ ok: boolean; canceled: boolean }> =>
      ipcRenderer.invoke(DIAGNOSTICS_CHANNELS.EXPORT_REPORT, renderer),
    repair: (action: DiagnosticRepairAction): Promise<{ ok: true }> =>
      ipcRenderer.invoke(DIAGNOSTICS_CHANNELS.REPAIR, action),
    openLogs: (): Promise<{ ok: boolean; reason?: string }> =>
      ipcRenderer.invoke(DIAGNOSTICS_CHANNELS.OPEN_LOGS),
    clearOldLogs: (): Promise<{ ok: true }> =>
      ipcRenderer.invoke(DIAGNOSTICS_CHANNELS.CLEAR_OLD_LOGS),
    setVerbose: (enabled: boolean): Promise<{ verboseUntil: string | null }> =>
      ipcRenderer.invoke(DIAGNOSTICS_CHANNELS.SET_VERBOSE, enabled),
    logStartup: (event: StartupDiagnosticEvent): Promise<void> =>
      ipcRenderer.invoke(DIAGNOSTICS_CHANNELS.STARTUP_EVENT, event),
  },
  e2eeFoundation: {
    status: (): Promise<E2eeFoundationStatus> => ipcRenderer.invoke(E2EE_CHANNELS.STATUS),
    initialize: (input: {
      accountId: string;
      deviceId: string;
      deviceDirectoryVersion: string;
    }): Promise<{ ok: true }> => ipcRenderer.invoke(E2EE_CHANNELS.INITIALIZE_FOUNDATION, input),
  },
  globalShortcut: {
    get: (): Promise<GlobalShortcutStatus> => ipcRenderer.invoke(GLOBAL_SHORTCUT_CHANNELS.GET),
    subscribe: (listener: (status: GlobalShortcutStatus) => void): (() => void) => {
      const handler = (_event: Electron.IpcRendererEvent, status: GlobalShortcutStatus) =>
        listener(status);
      ipcRenderer.on(GLOBAL_SHORTCUT_CHANNELS.CHANGED, handler);
      return () => ipcRenderer.removeListener(GLOBAL_SHORTCUT_CHANNELS.CHANGED, handler);
    },
    onOpenPalette: (listener: () => void): (() => void) => {
      const handler = () => listener();
      ipcRenderer.on(GLOBAL_SHORTCUT_CHANNELS.OPEN_PALETTE, handler);
      return () => ipcRenderer.removeListener(GLOBAL_SHORTCUT_CHANNELS.OPEN_PALETTE, handler);
    },
  },
  updates: {
    getStatus: (): Promise<DesktopUpdateStatus> =>
      ipcRenderer.invoke(DESKTOP_UPDATE_CHANNELS.GET_STATUS),
    setChannel: (channel: DesktopUpdateChannel): Promise<DesktopUpdateStatus> =>
      ipcRenderer.invoke(DESKTOP_UPDATE_CHANNELS.SET_CHANNEL, channel),
    setPreferences: (patch: Partial<DesktopUpdatePreferences>): Promise<DesktopUpdateStatus> =>
      ipcRenderer.invoke(DESKTOP_UPDATE_CHANNELS.SET_PREFERENCES, patch),
    check: (): Promise<DesktopUpdateStatus> => ipcRenderer.invoke(DESKTOP_UPDATE_CHANNELS.CHECK),
    download: (): Promise<DesktopUpdateStatus> =>
      ipcRenderer.invoke(DESKTOP_UPDATE_CHANNELS.DOWNLOAD),
    install: (): Promise<DesktopUpdateStatus> =>
      ipcRenderer.invoke(DESKTOP_UPDATE_CHANNELS.INSTALL),
    scheduleInstall: (mode: DesktopInstallBehavior): Promise<DesktopUpdateStatus> =>
      ipcRenderer.invoke(DESKTOP_UPDATE_CHANNELS.SCHEDULE_INSTALL, mode),
    snooze: (): Promise<DesktopUpdateStatus> => ipcRenderer.invoke(DESKTOP_UPDATE_CHANNELS.SNOOZE),
    relaunch: (): Promise<{ ok: boolean }> => ipcRenderer.invoke(DESKTOP_UPDATE_CHANNELS.RELAUNCH),
    getHistory: (): Promise<DesktopUpdateHistoryEntry[]> =>
      ipcRenderer.invoke(DESKTOP_UPDATE_CHANNELS.GET_HISTORY),
    rollback: (): Promise<DesktopUpdateStatus> =>
      ipcRenderer.invoke(DESKTOP_UPDATE_CHANNELS.ROLLBACK),
    setContext: (patch: {
      composing?: boolean;
      transferring?: boolean;
      inCall?: boolean;
      criticalOperation?: boolean;
      instanceUpdateActive?: boolean;
    }): Promise<{ ok: boolean }> => ipcRenderer.invoke(DESKTOP_UPDATE_CHANNELS.SET_CONTEXT, patch),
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
    isDevToolsOpen: (): Promise<{ open: boolean }> => ipcRenderer.invoke(DEVTOOLS_CHANNELS.IS_OPEN),
    reload: (): Promise<{ ok: boolean; reason?: string }> =>
      ipcRenderer.invoke(DEVTOOLS_CHANNELS.RELOAD),
    openLogsFolder: (): Promise<{ ok: boolean; reason?: string }> =>
      ipcRenderer.invoke(DEVTOOLS_CHANNELS.OPEN_LOGS),
  },
  presence: {
    getSystemIdleTime: (): Promise<number> =>
      ipcRenderer.invoke(PRESENCE_IDLE_CHANNELS.GET_SYSTEM_IDLE_TIME),
    /** "idle" after five minutes without input anywhere on the computer, or when locked. */
    getActivity: (): Promise<"active" | "idle"> =>
      ipcRenderer.invoke(PRESENCE_IDLE_CHANNELS.GET_ACTIVITY),
    subscribeActivity: (listener: (level: "active" | "idle") => void): (() => void) => {
      const handler = (_event: Electron.IpcRendererEvent, level: "active" | "idle") =>
        listener(level);
      ipcRenderer.on(PRESENCE_IDLE_CHANNELS.CHANGED, handler);
      return () => ipcRenderer.removeListener(PRESENCE_IDLE_CHANNELS.CHANGED, handler);
    },
  },
  localCore: {
    status: (): Promise<LocalCoreStatus> => ipcRenderer.invoke(LOCAL_CORE_CHANNELS.STATUS),
    open: (account: { instance: string; userId: string } | null): Promise<LocalCoreStatus> =>
      ipcRenderer.invoke(LOCAL_CORE_CHANNELS.OPEN, account),
    index: (messages: LocalIndexMessage[]): Promise<number> =>
      ipcRenderer.invoke(LOCAL_CORE_CHANNELS.INDEX, messages),
    remove: (ids: string[]): Promise<number> => ipcRenderer.invoke(LOCAL_CORE_CHANNELS.REMOVE, ids),
    search: (query: LocalSearchQuery): Promise<LocalSearchResult> =>
      ipcRenderer.invoke(LOCAL_CORE_CHANNELS.SEARCH, query),
    refresh: (): Promise<LocalCoreStatus> => ipcRenderer.invoke(LOCAL_CORE_CHANNELS.REFRESH),
    clear: (): Promise<LocalCoreStatus> => ipcRenderer.invoke(LOCAL_CORE_CHANNELS.CLEAR),
    forget: (account: LocalCoreAccount): Promise<LocalCoreStatus> =>
      ipcRenderer.invoke(LOCAL_CORE_CHANNELS.FORGET, { account }),
    cacheGet: (
      account: LocalCoreAccount,
      key: string,
    ): Promise<{ payload: string; updatedAt: number } | null> =>
      ipcRenderer.invoke(LOCAL_CORE_CHANNELS.CACHE_GET, { account, key }),
    cachePut: (account: LocalCoreAccount, entry: LocalCacheEntry): Promise<boolean> =>
      ipcRenderer.invoke(LOCAL_CORE_CHANNELS.CACHE_PUT, { account, entry }),
    cacheDrop: (account: LocalCoreAccount, keys: string[]): Promise<number> =>
      ipcRenderer.invoke(LOCAL_CORE_CHANNELS.CACHE_DROP, { account, keys }),
    cacheClear: (account: LocalCoreAccount): Promise<LocalCoreStatus> =>
      ipcRenderer.invoke(LOCAL_CORE_CHANNELS.CACHE_CLEAR, { account }),
    subscribe: (listener: (status: LocalCoreStatus) => void): (() => void) => {
      const handler = (_event: Electron.IpcRendererEvent, status: LocalCoreStatus) =>
        listener(status);
      ipcRenderer.on(LOCAL_CORE_CHANNELS.CHANGED, handler);
      return () => ipcRenderer.removeListener(LOCAL_CORE_CHANNELS.CHANGED, handler);
    },
  },
  crashReports: {
    get: (): Promise<DesktopHealthStatus> => ipcRenderer.invoke(DESKTOP_HEALTH_CHANNELS.GET),
    setConsent: (consent: CrashReportConsent): Promise<DesktopHealthStatus> =>
      ipcRenderer.invoke(DESKTOP_HEALTH_CHANNELS.SET_CONSENT, consent),
    sendPending: (): Promise<DesktopHealthStatus> =>
      ipcRenderer.invoke(DESKTOP_HEALTH_CHANNELS.SEND_PENDING),
    discardPending: (): Promise<DesktopHealthStatus> =>
      ipcRenderer.invoke(DESKTOP_HEALTH_CHANNELS.DISCARD_PENDING),
    reportRendererError: (error: { message: string; stack?: string }): Promise<void> =>
      ipcRenderer.invoke(DESKTOP_HEALTH_CHANNELS.REPORT_RENDERER_ERROR, error),
    subscribe: (listener: (status: DesktopHealthStatus) => void): (() => void) => {
      const handler = (_event: Electron.IpcRendererEvent, status: DesktopHealthStatus) =>
        listener(status);
      ipcRenderer.on(DESKTOP_HEALTH_CHANNELS.CHANGED, handler);
      return () => ipcRenderer.removeListener(DESKTOP_HEALTH_CHANNELS.CHANGED, handler);
    },
  },
  nowPlaying: {
    get: (): Promise<NowPlayingState> => ipcRenderer.invoke(NOW_PLAYING_CHANNELS.GET),
    /** Watch while a settings page is open, even when sharing is off. */
    setPreview: (watching: boolean): Promise<NowPlayingState> =>
      ipcRenderer.invoke(NOW_PLAYING_CHANNELS.SET_PREVIEW, watching === true),
    subscribe: (listener: (state: NowPlayingState) => void): (() => void) => {
      const handler = (_event: Electron.IpcRendererEvent, state: NowPlayingState) =>
        listener(state);
      ipcRenderer.on(NOW_PLAYING_CHANNELS.CHANGED, handler);
      return () => ipcRenderer.removeListener(NOW_PLAYING_CHANNELS.CHANGED, handler);
    },
  },
  activity: {
    get: (): Promise<AppActivityState> => ipcRenderer.invoke(APP_ACTIVITY_CHANNELS.GET),
    subscribe: (listener: (state: AppActivityState) => void): (() => void) => {
      const handler = (_event: Electron.IpcRendererEvent, state: AppActivityState) =>
        listener(state);
      ipcRenderer.on(APP_ACTIVITY_CHANNELS.CHANGED, handler);
      return () => ipcRenderer.removeListener(APP_ACTIVITY_CHANNELS.CHANGED, handler);
    },
    getPolicy: (): Promise<ResourcePolicy> => ipcRenderer.invoke(APP_ACTIVITY_CHANNELS.POLICY_GET),
    setNetwork: (value: { limited: boolean; offline: boolean }): Promise<{ ok: true }> =>
      ipcRenderer.invoke(APP_ACTIVITY_CHANNELS.POLICY_SET_NETWORK, value),
    subscribePolicy: (listener: (policy: ResourcePolicy) => void): (() => void) => {
      const handler = (_event: Electron.IpcRendererEvent, policy: ResourcePolicy) =>
        listener(policy);
      ipcRenderer.on(APP_ACTIVITY_CHANNELS.POLICY_CHANGED, handler);
      return () => ipcRenderer.removeListener(APP_ACTIVITY_CHANNELS.POLICY_CHANGED, handler);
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
    setBadge: (payload: { hasUnread: boolean; importantCount: number }): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke(BADGE_CHANNELS.SET, payload),
    showDesktop: (payload: {
      title: string;
      body: string;
      notificationId: string;
      command: DeepLinkCommand;
      conversationSecurityMode: "SERVER_ENCRYPTED" | "END_TO_END_ENCRYPTED" | null;
      silent?: boolean;
    }): Promise<{ ok: boolean; reason?: string }> =>
      ipcRenderer.invoke(BADGE_CHANNELS.NOTIFY, payload),
    onClick: (
      listener: (payload: { notificationId: string; command: DeepLinkCommand }) => void,
    ): (() => void) => {
      const handler = (
        _event: Electron.IpcRendererEvent,
        payload: {
          notificationId: string;
          command: DeepLinkCommand;
        },
      ) => listener(payload);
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

void ipcRenderer
  .invoke(DIAGNOSTICS_CHANNELS.STARTUP_EVENT, {
    process: "preload",
    stage: "preload_ready",
    outcome: "succeeded",
    durationMs: 0,
  } satisfies StartupDiagnosticEvent)
  .catch(() => undefined);

export type OrrbitBridge = typeof api;
