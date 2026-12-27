export type AppearanceMode =
  | "system"
  | "dark"
  | "light"
  | "midnight"
  | "oled"
  | "soft-dark"
  | "dimmed"
  | "warm-dark"
  | "high-contrast-dark"
  | "high-contrast-light"
  | "ocean"
  | "forest"
  | "purple"
  | "rose"
  | "amber";
export type AppLanguage = "en" | "fr";
export type MessageDensity = "compact" | "comfortable";
export type SidebarSize = "compact" | "default" | "wide";
export type BorderIntensity = "subtle" | "normal" | "strong";
export type ColorBlindFilter = "none" | "protanopia" | "deuteranopia" | "tritanopia";
export type DateFormat = "mdy" | "dmy" | "ymd";
export type TimeFormat = "12h" | "24h";
export type VideoQuality = "data-saver" | "auto" | "720p" | "1080p";
export type ScreenShareQuality = "smooth" | "balanced" | "text" | "high";
export type CloseBehavior = "tray" | "taskbar" | "quit" | "ask";
export type NotificationPrivacy = "preview" | "sender" | "generic";
export type ManualPresence = "online" | "away" | "do_not_disturb" | "invisible";
export type AppActivityState = "active" | "unfocused" | "hidden" | "minimized" | "system-suspended";

export interface DisplayMediaSource {
  id: string;
  name: string;
  kind: "screen" | "window";
  thumbnail: string;
  appIcon: string | null;
}

export interface RecentDesktopConversation {
  id: string;
  kind: "dm" | "channel";
  label: string;
  unreadCount: number;
  updatedAt: string;
}

export interface DesktopRendererState {
  authenticated: boolean;
  connection: "connected" | "connecting" | "disconnected";
  unreadCount: number;
  hasUnread: boolean;
  showTaskbarBadge: boolean;
  presence: ManualPresence;
  locked: boolean;
  recent: RecentDesktopConversation[];
}

export type DesktopNativeAction =
  | { type: "new-message" }
  | { type: "open-settings" }
  | { type: "open-unread" }
  | { type: "open-recent"; id: string; kind: "dm" | "channel" }
  | { type: "set-presence"; status: ManualPresence }
  | { type: "check-updates" };

/** One player Windows lists in its media controls. Stays on this computer. */
export interface MediaSessionSnapshot {
  /** Windows' id for the player (AppUserModelID). */
  appId: string;
  /** Process whose window shows the track, when it could be found (e.g. "Spotify"). */
  processName: string;
  title: string;
  artist: string;
  album: string;
  status: "playing" | "paused" | "stopped" | "other";
  isVideo: boolean;
  positionMs: number | null;
  durationMs: number | null;
  /** The cover as a `data:image/jpeg;base64,` URL (128 px square), or null. */
  artwork: string | null;
}

/** A message handed to the local core for search. Only what search needs. */
export interface LocalIndexMessage {
  id: string;
  scope: "channel" | "dm" | "thread";
  /** Channel or conversation id. */
  scopeId: string;
  workspaceId: string | null;
  authorId: string | null;
  authorName: string;
  /** Milliseconds since 1970. */
  createdAt: number;
  body: string;
}

export interface LocalSearchQuery {
  q: string;
  scope?: LocalIndexMessage["scope"];
  scopeId?: string;
  workspaceId?: string;
  limit?: number;
}

export interface LocalSearchHit {
  id: string;
  scope: LocalIndexMessage["scope"];
  scopeId: string;
  workspaceId: string | null;
  authorId: string | null;
  authorName: string;
  createdAt: number;
  /** Excerpt with matches between \u0002 and \u0003. */
  snippet: string;
}

export interface LocalSearchResult {
  hits: LocalSearchHit[];
  tookMs: number;
}

export interface LocalCoreStatus {
  /** The Rust helper is present on this computer. */
  available: boolean;
  enabled: boolean;
  open: boolean;
  messages: number;
  conversations: number;
  bytes: number;
  /** Conversations and lists kept to show at once, even offline. */
  cacheEntries: number;
  cacheBytes: number;
}

/** Whose files a local core request is for: it is refused for anyone else. */
export interface LocalCoreAccount {
  instance: string;
  userId: string;
}

/** A page the app keeps to show again at once (latest messages, a channel list…). */
export interface LocalCacheEntry {
  key: string;
  kind: "channel" | "dm";
  targetId: string;
  workspaceId?: string | null;
  /** JSON text. */
  payload: string;
}

export interface NowPlayingState {
  /** False off Windows, or when this Windows has no media controls API. */
  supported: boolean;
  running: boolean;
  sessions: MediaSessionSnapshot[];
}

export type CrashReportConsent = "ask" | "always" | "never";

/** A crash report as kept on this computer, exactly as it would be sent. */
export interface PendingCrashReport {
  id: string;
  appVersion: string;
  channel: string;
  platform: string;
  arch: string;
  osVersion?: string;
  electronVersion?: string;
  kind: string;
  process: string;
  message: string;
  stack?: string;
  occurredAt: string;
  uptimeSeconds?: number;
  safeMode: boolean;
  installationId: string;
}

export interface DesktopHealthStatus {
  consent: CrashReportConsent;
  /** Host that receives the reports, or null when this build has none. */
  destination: string | null;
  pending: PendingCrashReport[];
  sentCount: number;
  lastSentAt: string | null;
}

export interface MachineSettings {
  appearance: AppearanceMode;
  language: AppLanguage;
  accentColor: string;
  fontScale: number;
  interfaceZoom: number;
  messageDensity: MessageDensity;
  sidebarSize: SidebarSize;
  borderIntensity: BorderIntensity;
  roundedCorners: boolean;
  reducedTransparency: boolean;
  showAvatars: boolean;
  showTimestamps: boolean;
  showMemberList: boolean;
  operationsDeskCollapsed: boolean;
  conversationsPanelCollapsed: boolean;
  conversationsPanelPreferenceSet: boolean;
  reducedMotion: boolean;
  highContrast: boolean;
  focusIndicators: boolean;
  dyslexiaFont: boolean;
  colorBlindFilter: ColorBlindFilter;
  disableAnimations: boolean;
  autoplayMedia: boolean;
  captionsEnabled: boolean;
  announceNewMessages: boolean;
  announceConnectionChanges: boolean;
  adaptiveResourceUsage: boolean;
  reduceDataOnLimitedConnections: boolean;
  pauseAnimatedMediaInBackground: boolean;
  reduceAnimationsOnBattery: boolean;
  autoDownloadImages: boolean;
  autoDownloadVideos: boolean;
  autoDownloadFiles: boolean;
  maximumAutomaticDownloadBytes: number;
  globalShortcutEnabled: boolean;
  globalShortcutAccelerator: string;
  dateFormat: DateFormat;
  timeFormat: TimeFormat;
  timeZone: string;
  firstDayOfWeek: "sunday" | "monday";
  spellcheckLanguage: AppLanguage;
  inputDeviceId: string | null;
  outputDeviceId: string | null;
  videoDeviceId: string | null;
  inputVolume: number;
  outputVolume: number;
  noiseSuppression: boolean;
  echoCancellation: boolean;
  autoGainControl: boolean;
  pushToTalk: boolean;
  pushToTalkAccelerator: string;
  pushToTalkReleaseDelayMs: number;
  voiceActivityDetection: boolean;
  automaticSensitivity: boolean;
  voiceActivitySensitivity: number;
  backgroundBlur: boolean;
  videoQuality: VideoQuality;
  screenShareQuality: ScreenShareQuality;
  hardwareAcceleration: boolean;
  developerMode: boolean;
  masterSoundEnabled: boolean;
  messageSoundEnabled: boolean;
  mentionSoundEnabled: boolean;
  notificationVolume: number;
  soundPreset: string;
  mentionSoundPreset: string;
  /** Share what plays on this computer (Windows media controls). Off until switched on. */
  listeningShareEnabled: boolean;
  listeningIgnoreVideos: boolean;
  /** Send the track's cover along with it. */
  listeningShareArtwork: boolean;
  /** Keep an encrypted, searchable copy of seen messages on this computer. */
  localSearchEnabled: boolean;
  /** Player id → allowed. Players not listed fall back to their default. */
  listeningApps: Record<string, boolean>;
  showTray: boolean;
  startWithWindows: boolean;
  startMinimized: boolean;
  closeBehavior: CloseBehavior;
  flashTaskbar: boolean;
  enableJumpList: boolean;
  showRecentSystemConversations: boolean;
  notificationPrivacy: NotificationPrivacy;
  notificationPauseUntil: string | null;
  trayExplanationShown: boolean;
}

export interface AppMetadata {
  name: string;
  version: string;
  electronVersion: string;
  platform: NodeJS.Platform;
  isPackaged: boolean;
}

export type DiagnosticLevel =
  | "healthy"
  | "warning"
  | "error"
  | "unavailable"
  | "not_configured"
  | "checking";

export interface DiagnosticsSnapshot {
  generatedAt: string;
  application: {
    version: string;
    channel: DesktopUpdateChannel;
    electronVersion: string;
    operatingSystem: string;
    uptimeSeconds: number;
    backgroundMode: AppActivityState;
    safeMode: boolean;
    hardwareAcceleration: boolean;
    packaged: boolean;
    lastHealthyAt: string | null;
    lastRecoveryAt: string | null;
  };
  storage: {
    runtimeCacheBytes: number | null;
    offlineStateBytes: number | null;
    mediaCacheBytes: number | null;
    updateBytes: number | null;
    logBytes: number | null;
    availableDiskBytes: number | null;
    localDatabase: "unavailable";
    searchIndex: "unavailable";
  };
  background: {
    notificationsAvailable: boolean;
    notificationPaused: boolean;
    privacy: NotificationPrivacy;
    trayEnabled: boolean;
    startupWithWindows: boolean;
    backgroundAllowed: boolean;
    doNotDisturb: boolean | null;
  };
  logging: {
    verboseUntil: string | null;
    retentionDays: number;
    maximumFileBytes: number;
  };
  e2eeFoundation: {
    securityClaim: "End-to-end encryption is not currently available";
    protocol: "unavailable";
    storage: "uninitialized" | "ready" | "unavailable" | "corrupt";
    localSearch: "unavailable";
    productionReady: false;
    protocolSpikePackaged: false;
  };
}

export type StartupDiagnosticStage =
  | "main_process"
  | "preload_ready"
  | "renderer_startup"
  | "loading_configuration"
  | "checking_instance"
  | "checking_compatibility"
  | "restoring_session"
  | "refreshing_session"
  | "loading_account"
  | "connecting_realtime"
  | "synchronizing_messages"
  | "loading_workspaces"
  | "preparing_local_data"
  | "application_shell"
  | "ready";

export interface StartupDiagnosticEvent {
  process: "preload" | "renderer";
  stage: StartupDiagnosticStage;
  outcome: "started" | "succeeded" | "failed" | "timed_out" | "cancelled";
  durationMs: number;
  errorCategory?: string;
  attemptId?: number;
  operationId?: number;
  callSite?: string;
  transport?: "http" | "socket_io" | "local_storage" | "ipc";
  destinationHostname?: string;
  endpointCategory?: string;
  cancellationReason?: string;
}

export interface E2eeFoundationStatus {
  storage: "uninitialized" | "ready" | "unavailable" | "corrupt";
  accountCount: number;
  deviceCount: number;
  pendingEnvelopeCount: number;
  protocol: "unavailable";
  productionReady: false;
}

export type DiagnosticRepairAction = "runtime-caches" | "old-logs";

export interface DiagnosticReport {
  reportId: string;
  generatedAt: string;
  summary: string;
  diagnostics: DiagnosticsSnapshot;
  renderer: {
    connection: Record<string, unknown>;
    messages: Record<string, unknown>;
    update: Record<string, unknown>;
    resourcePolicy: Record<string, unknown>;
    voice: Record<string, unknown>;
  };
  recentLogs: Array<Record<string, unknown>>;
}

export interface ResourcePolicy {
  activity: AppActivityState;
  onBattery: boolean;
  energySaver: boolean;
  screenLocked: boolean;
  limitedNetwork: boolean;
  offline: boolean;
  safeMode: boolean;
  allowAnimations: boolean;
  allowMediaPreload: boolean;
  allowAutomaticDownloads: boolean;
  allowBackgroundPreviews: boolean;
  allowUpdateDownload: boolean;
  essentialMessaging: true;
  reasonCodes: string[];
}

export interface GlobalShortcutStatus {
  enabled: boolean;
  accelerator: string;
  registered: boolean;
  reason: "registered" | "disabled" | "development_disabled" | "invalid" | "unavailable";
}

export type DesktopUpdateChannel = "stable" | "beta" | "development";
export type DesktopInstallBehavior = "ask" | "on_close" | "on_restart" | "when_idle";
export type DesktopDownloadPhase =
  | "idle"
  | "checking"
  | "downloading"
  | "verifying"
  | "ready"
  | "failed";
export type DesktopUpdateLifecycle =
  | "idle"
  | "checking"
  | "available"
  | "downloading"
  | "verifying"
  | "waiting_install"
  | "installing"
  | "validating"
  | "updated"
  | "failed"
  | "rollback_available"
  | "rolling_back";

export interface DesktopUpdatePreferences {
  autoCheck: boolean;
  autoDownload: boolean;
  installBehavior: DesktopInstallBehavior;
  downloadOnMetered: boolean;
  downloadOnBattery: boolean;
}

export interface DesktopUpdateHistoryEntry {
  id: string;
  action: string;
  channel: DesktopUpdateChannel;
  previousVersion: string;
  targetVersion: string | null;
  status: string;
  detail: string | null;
  at: string;
}

export interface DesktopUpdateStatus {
  currentVersion: string;
  channel: DesktopUpdateChannel;
  latestVersion: string | null;
  updateAvailable: boolean;
  lastCheckedAt: string | null;
  releaseNotes: string | null;
  downloadUrl: string | null;
  canInstall: boolean;
  unavailableReason: "dev_build" | "feed_unconfigured" | "trust_unconfigured" | "up_to_date" | null;
  feedConfigured: boolean;
  isPackaged: boolean;
  preferences: DesktopUpdatePreferences;
  downloadPhase: DesktopDownloadPhase;
  downloadBytes: number;
  downloadTotalBytes: number | null;
  downloadPercent: number | null;
  verified: boolean;
  readyToInstall: boolean;
  pendingInstallMode: DesktopInstallBehavior | null;
  packagePath: string | null;
  lastError: string | null;
  snoozeUntil: string | null;
  rollbackAvailable: boolean;
  awaitingStartupHealth: boolean;
  lifecycle: DesktopUpdateLifecycle;
  /** A newer version is not offered here yet (staged rollout) or any more (halted). */
  rolloutHold?: { version: string; reason: "staged" | "halted"; percent: number | null } | null;
}

export type DesktopUpdateEvent =
  | { type: "update-available"; version: string }
  | { type: "update-ready"; version: string }
  | { type: "prepare-install"; version: string };

export type InstanceOrigin = "user" | "default" | "legacy";

export interface SavedInstanceConnection {
  id: string;
  baseUrl: string;
  apiBaseUrl: string;
  instanceName: string | null;
  isLocal: boolean;
  origin: InstanceOrigin;
  lastConnectedAt: string | null;
}

export interface InstanceConnectionSettings {
  schemaVersion: 2;
  activeInstanceId: string | null;
  instances: SavedInstanceConnection[];
}

export type AuthDeepLinkAction =
  | "verify-email"
  | "confirm-email-change"
  | "reset-password"
  | "invitation";
export type DeepLinkCommand =
  | { type: "open" }
  | { type: "open-workspace"; workspaceId: string }
  | { type: "open-channel"; workspaceId: string; channelId: string }
  | {
      type: "open-message";
      workspaceId: string;
      channelId: string;
      messageId: string;
    }
  | { type: "open-conversation"; conversationId: string }
  | { type: "open-dm"; conversationId: string; messageId?: string }
  | { type: "open-user"; userId: string }
  | { type: "join-invite"; inviteCode: string; instanceBaseUrl?: string }
  | { type: "open-settings"; section?: "notifications" | "ideas" | "reports" }
  | { type: "open-unread" };
export type DeepLinkPayload =
  | { action: AuthDeepLinkAction; token: string; instanceBaseUrl?: string }
  | DeepLinkCommand;
export type AuthDeepLinkPayload = Extract<DeepLinkPayload, { action: AuthDeepLinkAction }>;

export interface OfflineDraftRecord {
  key: string;
  accountId: string;
  kind: "channel" | "dm" | "conversation";
  targetId: string;
  workspaceId?: string | null;
  threadId?: string | null;
  content: string;
  replyToMessageId?: string | null;
  mentionedUserIds?: string[];
  mentionedChannelIds?: string[];
  quotedMessageIds?: string[];
  attachmentPlaceholders?: Array<{
    id: string;
    name: string;
    size: number;
    type: string;
    missing?: boolean;
  }>;
  scheduledFor?: string | null;
  scheduleTimezone?: string | null;
  updatedAt: string;
}

export interface RecoveryStatus {
  version: 1;
  cleanExit: boolean;
  exitReason: "running" | "quit" | "restart" | "update" | "shutdown";
  startupFailures: number;
  lastStartedAt: string;
  lastHealthyAt: string | null;
  lastKnownGoodVersion: string | null;
  safeMode: boolean;
  safeModePersistent: boolean;
  rendererRecoveries: number;
  lastContext: {
    activeView: string | null;
    route: string | null;
    selection:
      | { kind: "channel"; id: string }
      | { kind: "conversation"; id: string }
      | { kind: "dm"; id: string | null }
      | null;
  };
  windowBounds: { x: number; y: number; width: number; height: number } | null;
  windowMaximized: boolean;
  events: Array<{ at: string; kind: string; detail: unknown }>;
  currentVersion: string;
}

export interface OfflineOutboxRecord {
  accountId: string;
  clientMessageId: string;
  kind: "channel" | "dm";
  targetId: string;
  workspaceId?: string | null;
  payload: {
    content: string;
    parentId?: string | null;
    replyToMessageId?: string | null;
    mentionedUserIds?: string[];
    mentionedChannelIds?: string[];
    quotedMessageIds?: string[];
    attachmentIds?: string[];
    localAttachmentIds?: string[];
    attachmentSpoilers?: boolean[];
    captions?: Array<string | null>;
    temporary?: TemporaryPolicyInput;
  };
  state: "queued" | "sending" | "failed" | "cancelled";
  retryCount: number;
  nextRetryAt: string | null;
  lastErrorCode: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OfflineCacheRecord {
  key: string;
  accountId: string;
  kind: "channel" | "dm";
  targetId: string;
  workspaceId?: string | null;
  updatedAt: string;
  messages: unknown[];
}

export interface OfflineAccountState {
  drafts: OfflineDraftRecord[];
  outbox: OfflineOutboxRecord[];
  cache: OfflineCacheRecord[];
  attachments: OfflineAttachmentPlaceholder[];
}

export interface OfflineAttachmentPlaceholder {
  id: string;
  name: string;
  size: number;
  type: string;
  missing: boolean;
  createdAt: string;
}

import type { TemporaryPolicyInput } from "@orrbit/shared";
