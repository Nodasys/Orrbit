import type {
  AuthResultDTO,
  Login2faInput,
  LoginInput,
  RegisterInput,
  UserDTO,
} from "@orrbit/shared";
import type {
  AppMetadata,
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

/** Renderer-safe session. Refresh credentials never cross the bridge. */
export interface OrrbitSession {
  user: UserDTO;
  accessToken: string | null;
  sessionId: string;
}

export type OrrbitAuthResult = Omit<AuthResultDTO, "tokens"> & {
  accessToken?: string;
  sessionId?: string;
};

export type AppActivityState = "active" | "unfocused" | "hidden" | "minimized" | "system-suspended";

export interface OrrbitBridgeApi {
  platform: NodeJS.Platform;
  openExternalUrl: (url: string) => Promise<{ ok: boolean }>;
  session: {
    restore: () => Promise<OrrbitSession | null>;
    login: (input: LoginInput) => Promise<OrrbitAuthResult>;
    login2fa: (input: Login2faInput) => Promise<OrrbitAuthResult>;
    register: (input: RegisterInput) => Promise<OrrbitAuthResult>;
    installAdministrator: (input: {
      username: string;
      displayName: string;
      email: string;
      password: string;
      passwordConfirm: string;
    }) => Promise<{ session: OrrbitSession; installationSessionToken: string }>;
    refresh: () => Promise<OrrbitSession | null>;
    updateUser: (user: UserDTO) => Promise<void>;
    logout: () => Promise<void>;
    clear: () => Promise<void>;
  };
  recovery: {
    get: () => Promise<RecoveryStatus>;
    markHealthy: (context: {
      activeView: string;
      route: string;
      selection: { kind: "channel" | "conversation" | "dm"; id: string | null } | null;
    }) => Promise<RecoveryStatus>;
    saveContext: (context: {
      activeView: string;
      route: string;
      selection: { kind: "channel" | "conversation" | "dm"; id: string | null } | null;
    }) => Promise<RecoveryStatus>;
    repairCaches: () => Promise<{ ok: boolean }>;
    restartSafe: () => Promise<void>;
    restartSafeOnce: () => Promise<void>;
    restartNormal: () => Promise<void>;
    quit: () => Promise<void>;
  };
  settings: {
    get: () => Promise<MachineSettings>;
    set: (patch: Partial<MachineSettings>) => Promise<MachineSettings>;
    reset: () => Promise<MachineSettings>;
    subscribe: (listener: (settings: MachineSettings) => void) => () => void;
  };
  media: {
    listDisplaySources: () => Promise<DisplayMediaSource[]>;
    selectDisplaySource: (
      id: string,
      shareAudio: boolean,
    ) => Promise<{ ok: true; generation: number }>;
    clearDisplaySource: () => Promise<{ ok: true }>;
  };
  offline: {
    load: (accountId: string) => Promise<OfflineAccountState>;
    putDraft: (record: OfflineDraftRecord) => Promise<void>;
    deleteDraft: (accountId: string, key: string) => Promise<void>;
    putOutbox: (record: OfflineOutboxRecord) => Promise<void>;
    deleteOutbox: (accountId: string, clientMessageId: string) => Promise<void>;
    putCache: (record: OfflineCacheRecord) => Promise<void>;
    /** Older builds do not have it. */
    clearCache?: (accountId: string) => Promise<void>;
    clearAccount: (accountId: string) => Promise<void>;
    stageFile: (accountId: string, file: File) => Promise<OfflineAttachmentPlaceholder>;
    readFile: (
      accountId: string,
      id: string,
    ) => Promise<{
      id: string;
      name: string;
      size: number;
      type: string;
      data: Uint8Array;
    }>;
    deleteFile: (accountId: string, id: string) => Promise<void>;
  };
  desktop: {
    setState: (state: DesktopRendererState) => Promise<DesktopRendererState>;
    requestAttention: (payload: { important: boolean; muted: boolean }) => Promise<{ ok: boolean }>;
    setTitleBarColors: (colors: { color: string; symbolColor: string }) => Promise<{ ok: boolean }>;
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
  diagnostics: {
    get: () => Promise<DiagnosticsSnapshot>;
    previewReport: (renderer: unknown) => Promise<DiagnosticReport>;
    exportReport: (renderer: unknown) => Promise<{ ok: boolean; canceled: boolean }>;
    repair: (action: DiagnosticRepairAction) => Promise<{ ok: true }>;
    openLogs: () => Promise<{ ok: boolean; reason?: string }>;
    clearOldLogs: () => Promise<{ ok: true }>;
    setVerbose: (enabled: boolean) => Promise<{ verboseUntil: string | null }>;
    logStartup: (event: StartupDiagnosticEvent) => Promise<void>;
  };
  e2eeFoundation: {
    status: () => Promise<E2eeFoundationStatus>;
    initialize: (input: {
      accountId: string;
      deviceId: string;
      deviceDirectoryVersion: string;
    }) => Promise<{ ok: true }>;
  };
  globalShortcut: {
    get: () => Promise<GlobalShortcutStatus>;
    subscribe: (listener: (status: GlobalShortcutStatus) => void) => () => void;
    onOpenPalette: (listener: () => void) => () => void;
  };
  updates?: {
    getStatus: () => Promise<DesktopUpdateStatus>;
    setChannel: (channel: DesktopUpdateChannel) => Promise<DesktopUpdateStatus>;
    setPreferences: (patch: Partial<DesktopUpdatePreferences>) => Promise<DesktopUpdateStatus>;
    check: () => Promise<DesktopUpdateStatus>;
    download: () => Promise<DesktopUpdateStatus>;
    install: () => Promise<DesktopUpdateStatus>;
    scheduleInstall: (mode: DesktopInstallBehavior) => Promise<DesktopUpdateStatus>;
    snooze: () => Promise<DesktopUpdateStatus>;
    relaunch: () => Promise<{ ok: boolean }>;
    getHistory: () => Promise<DesktopUpdateHistoryEntry[]>;
    rollback: () => Promise<DesktopUpdateStatus>;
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
    /** Older builds do not have these. */
    getActivity?: () => Promise<"active" | "idle">;
    subscribeActivity?: (listener: (level: "active" | "idle") => void) => () => void;
  };
  /** Older builds do not have it. */
  localCore?: {
    status: () => Promise<LocalCoreStatus>;
    open: (account: { instance: string; userId: string } | null) => Promise<LocalCoreStatus>;
    index: (messages: LocalIndexMessage[]) => Promise<number>;
    remove: (ids: string[]) => Promise<number>;
    search: (query: LocalSearchQuery) => Promise<LocalSearchResult>;
    refresh: () => Promise<LocalCoreStatus>;
    /** Clears the search index; the cache stays. */
    clear: () => Promise<LocalCoreStatus>;
    /** Clears everything this computer keeps for the account: index and cache. */
    forget?: (account: LocalCoreAccount) => Promise<LocalCoreStatus>;
    /**
     * Older builds do not have the cache. Rejects when the core is not running or
     * has another account open.
     */
    cacheGet?: (
      account: LocalCoreAccount,
      key: string,
    ) => Promise<{ payload: string; updatedAt: number } | null>;
    cachePut?: (account: LocalCoreAccount, entry: LocalCacheEntry) => Promise<boolean>;
    cacheDrop?: (account: LocalCoreAccount, keys: string[]) => Promise<number>;
    cacheClear?: (account: LocalCoreAccount) => Promise<LocalCoreStatus>;
    subscribe: (listener: (status: LocalCoreStatus) => void) => () => void;
  };
  /** Older builds do not have it. */
  crashReports?: {
    get: () => Promise<DesktopHealthStatus>;
    setConsent: (consent: CrashReportConsent) => Promise<DesktopHealthStatus>;
    sendPending: () => Promise<DesktopHealthStatus>;
    discardPending: () => Promise<DesktopHealthStatus>;
    reportRendererError: (error: { message: string; stack?: string }) => Promise<void>;
    subscribe: (listener: (status: DesktopHealthStatus) => void) => () => void;
  };
  /** Older builds (and other systems) may not have it. */
  nowPlaying?: {
    get: () => Promise<NowPlayingState>;
    setPreview: (watching: boolean) => Promise<NowPlayingState>;
    subscribe: (listener: (state: NowPlayingState) => void) => () => void;
  };
  activity?: {
    get: () => Promise<AppActivityState>;
    subscribe: (listener: (state: AppActivityState) => void) => () => void;
    getPolicy: () => Promise<ResourcePolicy>;
    setNetwork: (value: { limited: boolean; offline: boolean }) => Promise<{ ok: true }>;
    subscribePolicy: (listener: (policy: ResourcePolicy) => void) => () => void;
  };
  shell: {
    openExternalUrl: (url: string) => Promise<{ ok: boolean }>;
  };
  deepLinks: {
    getPending: () => Promise<DeepLinkPayload | null>;
    subscribe: (listener: (payload: DeepLinkPayload) => void) => () => void;
  };
  notifications?: {
    setBadge: (payload: { hasUnread: boolean; importantCount: number }) => Promise<{ ok: boolean }>;
    showDesktop: (payload: {
      title: string;
      body: string;
      notificationId: string;
      command: DeepLinkCommand;
      conversationSecurityMode: "SERVER_ENCRYPTED" | "END_TO_END_ENCRYPTED" | null;
      silent?: boolean;
    }) => Promise<{ ok: boolean; reason?: string }>;
    onClick: (
      listener: (payload: { notificationId: string; command: DeepLinkCommand }) => void,
    ) => () => void;
    isWindowFocused?: () => boolean;
  };
}

declare global {
  interface Window {
    orrbit: OrrbitBridgeApi;
    /** Set while the signed-in tab strip is mounted so Ctrl/Cmd+W closes a tab. */
    __orrbitCloseTab?: () => boolean;
  }
}

export {};
