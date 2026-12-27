import type { MachineSettings } from "../preload/bridge-types.js";
import { boundedNumber, safeVideoQuality } from "./machine-settings-voice-core.js";

/** Defaults and validation for machine settings. No Electron here: the web client uses it too. */
export const DEFAULT_MACHINE_SETTINGS: MachineSettings = {
  appearance: "system",
  language: "en",
  accentColor: "#f97316",
  fontScale: 1,
  interfaceZoom: 1,
  messageDensity: "comfortable",
  sidebarSize: "default",
  borderIntensity: "normal",
  roundedCorners: true,
  reducedTransparency: false,
  showAvatars: true,
  showTimestamps: true,
  showMemberList: true,
  operationsDeskCollapsed: false,
  conversationsPanelCollapsed: false,
  conversationsPanelPreferenceSet: false,
  reducedMotion: false,
  highContrast: false,
  focusIndicators: true,
  dyslexiaFont: false,
  colorBlindFilter: "none",
  disableAnimations: false,
  autoplayMedia: false,
  captionsEnabled: false,
  announceNewMessages: false,
  announceConnectionChanges: true,
  adaptiveResourceUsage: true,
  reduceDataOnLimitedConnections: true,
  pauseAnimatedMediaInBackground: true,
  reduceAnimationsOnBattery: true,
  autoDownloadImages: true,
  autoDownloadVideos: false,
  autoDownloadFiles: false,
  maximumAutomaticDownloadBytes: 25 * 1024 * 1024,
  globalShortcutEnabled: true,
  globalShortcutAccelerator: "Ctrl+Alt+O",
  dateFormat: "dmy",
  timeFormat: "24h",
  timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  firstDayOfWeek: "monday",
  spellcheckLanguage: "en",
  inputDeviceId: null,
  outputDeviceId: null,
  videoDeviceId: null,
  inputVolume: 0.8,
  outputVolume: 0.8,
  noiseSuppression: true,
  echoCancellation: true,
  autoGainControl: true,
  pushToTalk: false,
  pushToTalkAccelerator: "Space",
  pushToTalkReleaseDelayMs: 120,
  voiceActivityDetection: true,
  automaticSensitivity: true,
  voiceActivitySensitivity: 0.5,
  backgroundBlur: false,
  videoQuality: "auto",
  screenShareQuality: "text",
  hardwareAcceleration: true,
  developerMode: false,
  masterSoundEnabled: true,
  messageSoundEnabled: true,
  mentionSoundEnabled: true,
  notificationVolume: 0.7,
  soundPreset: "default",
  mentionSoundPreset: "bright",
  listeningShareEnabled: false,
  listeningIgnoreVideos: true,
  listeningShareArtwork: true,
  localSearchEnabled: true,
  listeningApps: {},
  showTray: true,
  startWithWindows: false,
  startMinimized: true,
  closeBehavior: "tray",
  flashTaskbar: true,
  enableJumpList: true,
  showRecentSystemConversations: true,
  notificationPrivacy: "preview",
  notificationPauseUntil: null,
  trayExplanationShown: false,
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function asBool(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function asString(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim() ? value : fallback;
}

function asNullableString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

const APPEARANCE_MODES = new Set([
  "system",
  "dark",
  "light",
  "midnight",
  "oled",
  "soft-dark",
  "dimmed",
  "warm-dark",
  "high-contrast-dark",
  "high-contrast-light",
  "ocean",
  "forest",
  "purple",
  "rose",
  "amber",
]);

const SAFE_ACCENTS = new Set([
  "#f97316",
  "#5b7cfa",
  "#22c55e",
  "#e0407e",
  "#8b5cf6",
  "#0ea5e9",
  "#f59e0b",
]);

function isAppearance(value: unknown): value is MachineSettings["appearance"] {
  return typeof value === "string" && APPEARANCE_MODES.has(value);
}

function asAccent(value: unknown): string {
  const candidate = asString(value, DEFAULT_MACHINE_SETTINGS.accentColor).toLowerCase();
  return SAFE_ACCENTS.has(candidate) ? candidate : DEFAULT_MACHINE_SETTINGS.accentColor;
}

/** Player id → allowed. Keys are the ids the renderer derives, never raw window titles. */
function asAppChoices(value: unknown): Record<string, boolean> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const choices: Record<string, boolean> = {};
  for (const [key, allowed] of Object.entries(value).slice(0, 60)) {
    if (/^[a-z0-9][a-z0-9-]{0,39}$/.test(key) && typeof allowed === "boolean") {
      choices[key] = allowed;
    }
  }
  return choices;
}

export function sanitizeMachineSettings(value: unknown): MachineSettings {
  if (!value || typeof value !== "object") return { ...DEFAULT_MACHINE_SETTINGS };
  const candidate = value as Partial<MachineSettings>;
  const defaults = DEFAULT_MACHINE_SETTINGS;
  return {
    appearance: isAppearance(candidate.appearance) ? candidate.appearance : "system",
    language: candidate.language === "fr" ? "fr" : "en",
    accentColor: asAccent(candidate.accentColor),
    fontScale: clamp(Number(candidate.fontScale) || defaults.fontScale, 0.8, 1.5),
    interfaceZoom: clamp(Number(candidate.interfaceZoom) || defaults.interfaceZoom, 0.85, 2),
    messageDensity: candidate.messageDensity === "compact" ? "compact" : "comfortable",
    sidebarSize:
      candidate.sidebarSize === "compact" || candidate.sidebarSize === "wide"
        ? candidate.sidebarSize
        : "default",
    borderIntensity:
      candidate.borderIntensity === "subtle" || candidate.borderIntensity === "strong"
        ? candidate.borderIntensity
        : "normal",
    roundedCorners: asBool(candidate.roundedCorners, defaults.roundedCorners),
    reducedTransparency: asBool(candidate.reducedTransparency, defaults.reducedTransparency),
    showAvatars: asBool(candidate.showAvatars, defaults.showAvatars),
    showTimestamps: asBool(candidate.showTimestamps, defaults.showTimestamps),
    showMemberList: asBool(candidate.showMemberList, defaults.showMemberList),
    operationsDeskCollapsed: asBool(
      candidate.operationsDeskCollapsed,
      defaults.operationsDeskCollapsed,
    ),
    conversationsPanelCollapsed: asBool(
      candidate.conversationsPanelCollapsed,
      defaults.conversationsPanelCollapsed,
    ),
    conversationsPanelPreferenceSet: asBool(
      candidate.conversationsPanelPreferenceSet,
      defaults.conversationsPanelPreferenceSet,
    ),
    reducedMotion: asBool(candidate.reducedMotion, defaults.reducedMotion),
    highContrast: asBool(candidate.highContrast, defaults.highContrast),
    focusIndicators: asBool(candidate.focusIndicators, defaults.focusIndicators),
    dyslexiaFont: asBool(candidate.dyslexiaFont, defaults.dyslexiaFont),
    colorBlindFilter:
      candidate.colorBlindFilter === "protanopia" ||
      candidate.colorBlindFilter === "deuteranopia" ||
      candidate.colorBlindFilter === "tritanopia"
        ? candidate.colorBlindFilter
        : "none",
    disableAnimations: asBool(candidate.disableAnimations, defaults.disableAnimations),
    autoplayMedia: asBool(candidate.autoplayMedia, defaults.autoplayMedia),
    captionsEnabled: asBool(candidate.captionsEnabled, defaults.captionsEnabled),
    announceNewMessages: asBool(candidate.announceNewMessages, defaults.announceNewMessages),
    announceConnectionChanges: asBool(
      candidate.announceConnectionChanges,
      defaults.announceConnectionChanges,
    ),
    adaptiveResourceUsage: asBool(candidate.adaptiveResourceUsage, defaults.adaptiveResourceUsage),
    reduceDataOnLimitedConnections: asBool(
      candidate.reduceDataOnLimitedConnections,
      defaults.reduceDataOnLimitedConnections,
    ),
    pauseAnimatedMediaInBackground: asBool(
      candidate.pauseAnimatedMediaInBackground,
      defaults.pauseAnimatedMediaInBackground,
    ),
    reduceAnimationsOnBattery: asBool(
      candidate.reduceAnimationsOnBattery,
      defaults.reduceAnimationsOnBattery,
    ),
    autoDownloadImages: asBool(candidate.autoDownloadImages, defaults.autoDownloadImages),
    autoDownloadVideos: asBool(candidate.autoDownloadVideos, defaults.autoDownloadVideos),
    autoDownloadFiles: asBool(candidate.autoDownloadFiles, defaults.autoDownloadFiles),
    maximumAutomaticDownloadBytes: clamp(
      Number(candidate.maximumAutomaticDownloadBytes) || defaults.maximumAutomaticDownloadBytes,
      1024 * 1024,
      1024 * 1024 * 1024,
    ),
    globalShortcutEnabled: asBool(candidate.globalShortcutEnabled, defaults.globalShortcutEnabled),
    globalShortcutAccelerator:
      typeof candidate.globalShortcutAccelerator === "string"
        ? candidate.globalShortcutAccelerator.slice(0, 80)
        : defaults.globalShortcutAccelerator,
    dateFormat:
      candidate.dateFormat === "mdy" || candidate.dateFormat === "ymd"
        ? candidate.dateFormat
        : "dmy",
    timeFormat: candidate.timeFormat === "12h" ? "12h" : "24h",
    timeZone: asString(candidate.timeZone, defaults.timeZone),
    firstDayOfWeek: candidate.firstDayOfWeek === "sunday" ? "sunday" : "monday",
    spellcheckLanguage: candidate.spellcheckLanguage === "fr" ? "fr" : "en",
    inputDeviceId: asNullableString(candidate.inputDeviceId),
    outputDeviceId: asNullableString(candidate.outputDeviceId),
    videoDeviceId: asNullableString(candidate.videoDeviceId),
    inputVolume: boundedNumber(candidate.inputVolume, defaults.inputVolume, 0, 1),
    outputVolume: boundedNumber(candidate.outputVolume, defaults.outputVolume, 0, 1),
    noiseSuppression: asBool(candidate.noiseSuppression, defaults.noiseSuppression),
    echoCancellation: asBool(candidate.echoCancellation, defaults.echoCancellation),
    autoGainControl: asBool(candidate.autoGainControl, defaults.autoGainControl),
    pushToTalk: asBool(candidate.pushToTalk, defaults.pushToTalk),
    pushToTalkAccelerator:
      typeof candidate.pushToTalkAccelerator === "string"
        ? candidate.pushToTalkAccelerator.slice(0, 80)
        : defaults.pushToTalkAccelerator,
    pushToTalkReleaseDelayMs: boundedNumber(
      candidate.pushToTalkReleaseDelayMs,
      defaults.pushToTalkReleaseDelayMs,
      0,
      2_000,
    ),
    voiceActivityDetection: asBool(
      candidate.voiceActivityDetection,
      defaults.voiceActivityDetection,
    ),
    automaticSensitivity: asBool(candidate.automaticSensitivity, defaults.automaticSensitivity),
    voiceActivitySensitivity: boundedNumber(
      candidate.voiceActivitySensitivity,
      defaults.voiceActivitySensitivity,
      0,
      1,
    ),
    backgroundBlur: asBool(candidate.backgroundBlur, defaults.backgroundBlur),
    videoQuality: safeVideoQuality(candidate.videoQuality),
    screenShareQuality:
      candidate.screenShareQuality === "smooth" ||
      candidate.screenShareQuality === "balanced" ||
      candidate.screenShareQuality === "high"
        ? candidate.screenShareQuality
        : "text",
    hardwareAcceleration: asBool(candidate.hardwareAcceleration, defaults.hardwareAcceleration),
    developerMode: asBool(candidate.developerMode, defaults.developerMode),
    masterSoundEnabled: asBool(candidate.masterSoundEnabled, defaults.masterSoundEnabled),
    messageSoundEnabled: asBool(candidate.messageSoundEnabled, defaults.messageSoundEnabled),
    mentionSoundEnabled: asBool(candidate.mentionSoundEnabled, defaults.mentionSoundEnabled),
    notificationVolume: boundedNumber(
      candidate.notificationVolume,
      defaults.notificationVolume,
      0,
      1,
    ),
    soundPreset: asString(candidate.soundPreset, defaults.soundPreset),
    mentionSoundPreset: asString(candidate.mentionSoundPreset, defaults.mentionSoundPreset),
    listeningShareEnabled: asBool(candidate.listeningShareEnabled, defaults.listeningShareEnabled),
    listeningIgnoreVideos: asBool(candidate.listeningIgnoreVideos, defaults.listeningIgnoreVideos),
    listeningShareArtwork: asBool(candidate.listeningShareArtwork, defaults.listeningShareArtwork),
    localSearchEnabled: asBool(candidate.localSearchEnabled, defaults.localSearchEnabled),
    listeningApps: asAppChoices(candidate.listeningApps),
    showTray: asBool(candidate.showTray, defaults.showTray),
    startWithWindows: asBool(candidate.startWithWindows, defaults.startWithWindows),
    startMinimized: asBool(candidate.startMinimized, defaults.startMinimized),
    closeBehavior:
      candidate.closeBehavior === "taskbar" ||
      candidate.closeBehavior === "quit" ||
      candidate.closeBehavior === "ask"
        ? candidate.closeBehavior
        : "tray",
    flashTaskbar: asBool(candidate.flashTaskbar, defaults.flashTaskbar),
    enableJumpList: asBool(candidate.enableJumpList, defaults.enableJumpList),
    showRecentSystemConversations: asBool(
      candidate.showRecentSystemConversations,
      defaults.showRecentSystemConversations,
    ),
    notificationPrivacy:
      candidate.notificationPrivacy === "sender" || candidate.notificationPrivacy === "generic"
        ? candidate.notificationPrivacy
        : "preview",
    notificationPauseUntil:
      candidate.notificationPauseUntil === "indefinite" ||
      (typeof candidate.notificationPauseUntil === "string" &&
        Number.isFinite(Date.parse(candidate.notificationPauseUntil)))
        ? candidate.notificationPauseUntil
        : null,
    trayExplanationShown: asBool(candidate.trayExplanationShown, defaults.trayExplanationShown),
  };
}
