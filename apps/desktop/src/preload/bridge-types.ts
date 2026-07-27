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
export type VideoQuality = "auto" | "720p" | "1080p";
export type CloseBehavior = "tray" | "taskbar" | "quit" | "ask";
export type NotificationPrivacy = "preview" | "sender" | "generic";
export type ManualPresence = "online" | "away" | "do_not_disturb" | "invisible";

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
  voiceActivityDetection: boolean;
  backgroundBlur: boolean;
  videoQuality: VideoQuality;
  hardwareAcceleration: boolean;
  developerMode: boolean;
  masterSoundEnabled: boolean;
  messageSoundEnabled: boolean;
  mentionSoundEnabled: boolean;
  notificationVolume: number;
  soundPreset: string;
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
  userDataPath: string;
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
  unavailableReason: "dev_build" | "feed_unconfigured" | "up_to_date" | null;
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
}

export type DesktopUpdateEvent =
  | { type: "update-available"; version: string }
  | { type: "update-ready"; version: string };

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

export interface DeepLinkPayload {
  action: "verify-email" | "confirm-email-change" | "reset-password" | "invitation";
  token: string;
}
