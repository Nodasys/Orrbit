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
}

export interface AppMetadata {
  name: string;
  version: string;
  electronVersion: string;
  platform: NodeJS.Platform;
  isPackaged: boolean;
  userDataPath: string;
}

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
