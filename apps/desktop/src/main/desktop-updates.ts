import { spawn } from "node:child_process";
import {
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  statfsSync,
  writeFileSync,
} from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { ORRBIT_API_COMPATIBILITY_VERSION, parseSemVer, satisfiesMinimum } from "@orrbit/shared";
import {
  app,
  BrowserWindow,
  type IpcMain,
  Notification,
  nativeImage,
  powerMonitor,
  shell,
} from "electron";
import { markRecoveryExit } from "./app-recovery.js";
import { DESKTOP_UPDATE_CHANNELS } from "./desktop-updates-channels.js";
import {
  type DesktopReleaseConfig,
  desktopUpdateTrustPolicy,
  parseDesktopReleaseConfig,
} from "./desktop-updates-config.js";
import { verifyDesktopManifestSignature } from "./desktop-updates-manifest.js";
import {
  AUTO_CHECK_INTERVAL_MS,
  AUTO_CHECK_STARTUP_DELAY_MS,
  canAutoDownload,
  DEFAULT_DESKTOP_UPDATE_PREFERENCES,
  type DesktopInstallBehavior,
  type DesktopUpdatePreferences,
  defaultAutoDownloadForChannel,
  IDLE_INSTALL_SECONDS,
  isSnoozed,
  isUnsafeToRestart,
  shouldSkipAutoCheck,
  UPDATE_READY_SNOOZE_MS,
  wouldDowngrade,
} from "./desktop-updates-policy.js";
import { trustedPackageUrl } from "./desktop-updates-trust.js";
import { safeUnlink, verifyUpdatePackage } from "./desktop-updates-verify.js";
import { isNewerVersion } from "./desktop-updates-version.js";
import { trustedIpcHandler } from "./trusted-renderer.js";

export { DESKTOP_UPDATE_CHANNELS } from "./desktop-updates-channels.js";
export type {
  DesktopInstallBehavior,
  DesktopUpdatePreferences,
} from "./desktop-updates-policy.js";
export { isNewerVersion } from "./desktop-updates-version.js";

export type DesktopUpdateChannel = "stable" | "beta" | "development";

export type DesktopUpdateHistoryAction =
  | "checked"
  | "downloaded"
  | "verified"
  | "verify_failed"
  | "download_failed"
  | "install_started"
  | "install_scheduled"
  | "install_opened"
  | "rollback_started"
  | "validated"
  | "relaunched"
  | "snoozed";

export interface DesktopUpdateHistoryEntry {
  id: string;
  action: DesktopUpdateHistoryAction;
  channel: DesktopUpdateChannel;
  previousVersion: string;
  targetVersion: string | null;
  status: "completed" | "up_to_date" | "available" | "failed" | "unavailable" | "ready";
  detail: string | null;
  at: string;
}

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
}

interface PendingPackage {
  channel: DesktopUpdateChannel;
  version: string;
  path: string;
  sha256: string;
  packageSizeBytes: number;
  signature: string | null;
  verified: boolean;
  downloadUrl: string;
}

interface DesktopUpdateState {
  channel: DesktopUpdateChannel;
  preferences: DesktopUpdatePreferences;
  lastCheckedAt: string | null;
  latestVersion: string | null;
  releaseNotes: string | null;
  downloadUrl: string | null;
  expectedSha256: string | null;
  expectedSignature: string | null;
  expectedPackageSize: number | null;
  minimumFreeStorageBytes: number;
  history: DesktopUpdateHistoryEntry[];
  pendingPackage: PendingPackage | null;
  pendingInstallMode: DesktopInstallBehavior | null;
  snoozeUntil: string | null;
  lastError: string | null;
  downloadPhase: DesktopDownloadPhase;
  downloadBytes: number;
  downloadTotalBytes: number | null;
  lastKnownGoodPackage: PendingPackage | null;
  rollbackPackage: PendingPackage | null;
  awaitingHealthVersion: string | null;
  dataCompatibilityVersion: 1;
  lifecycle: DesktopUpdateLifecycle;
}

interface FeedManifest {
  product?: string;
  channel?: DesktopUpdateChannel;
  version?: string;
  releaseNotes?: string;
  notes?: string;
  downloadUrl?: string;
  url?: string;
  sha256?: string;
  checksum?: string;
  signature?: string;
  manifestSignature?: string;
  packageSizeBytes?: number;
  minimumFreeStorageBytes?: number;
  compatibilityVersion?: number;
  dataCompatibilityVersion?: number;
  platform?: string;
  arch?: string;
  supportedArchitectures?: string[];
  minimumSupportedVersion?: string;
}

interface RuntimeContext {
  composing: boolean;
  transferring: boolean;
  inCall: boolean;
  criticalOperation: boolean;
  instanceUpdateActive: boolean;
  metered: boolean;
}

const CHANNELS = new Set<DesktopUpdateChannel>(["stable", "beta", "development"]);
const INSTALL_BEHAVIORS = new Set<DesktopInstallBehavior>([
  "ask",
  "on_close",
  "on_restart",
  "when_idle",
]);

let autoCheckTimer: ReturnType<typeof setInterval> | null = null;
let idleWatchTimer: ReturnType<typeof setInterval> | null = null;
let downloadAbort: AbortController | null = null;
let checkInFlight: Promise<DesktopUpdateStatus> | null = null;
let downloadInFlight: Promise<DesktopUpdateStatus> | null = null;
let desktopProgressReporter:
  | ((
      progress: {
        transferred: number;
        total: number | null;
        state?: "normal" | "error" | "indeterminate";
      } | null,
    ) => void)
  | null = null;

class DesktopUpdateError extends Error {
  constructor(
    message: string,
    readonly diagnostic: string,
  ) {
    super(message);
  }
}

export function setDesktopUpdateProgressReporter(reporter: typeof desktopProgressReporter): void {
  desktopProgressReporter = reporter;
}
let applyingOnQuit = false;
let runtimeContext: RuntimeContext = {
  composing: false,
  transferring: false,
  inCall: false,
  criticalOperation: false,
  instanceUpdateActive: false,
  metered: false,
};

function statePath(): string {
  return join(app.getPath("userData"), "desktop-updates.json");
}

function packagesDir(): string {
  const dir = join(app.getPath("userData"), "desktop-update-packages");
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  return dir;
}

function defaultState(): DesktopUpdateState {
  return {
    channel: "stable",
    preferences: { ...DEFAULT_DESKTOP_UPDATE_PREFERENCES },
    lastCheckedAt: null,
    latestVersion: null,
    releaseNotes: null,
    downloadUrl: null,
    expectedSha256: null,
    expectedSignature: null,
    expectedPackageSize: null,
    minimumFreeStorageBytes: 512 * 1024 * 1024,
    history: [],
    pendingPackage: null,
    pendingInstallMode: null,
    snoozeUntil: null,
    lastError: null,
    downloadPhase: "idle",
    downloadBytes: 0,
    downloadTotalBytes: null,
    lastKnownGoodPackage: null,
    rollbackPackage: null,
    awaitingHealthVersion: null,
    dataCompatibilityVersion: 1,
    lifecycle: "idle",
  };
}

function sanitizePreferences(
  value: Partial<DesktopUpdatePreferences> | undefined,
  channel: DesktopUpdateChannel,
): DesktopUpdatePreferences {
  const base = {
    ...DEFAULT_DESKTOP_UPDATE_PREFERENCES,
    autoDownload: defaultAutoDownloadForChannel(channel),
  };
  if (!value) return base;
  return {
    autoCheck: value.autoCheck ?? base.autoCheck,
    autoDownload: value.autoDownload ?? base.autoDownload,
    installBehavior: INSTALL_BEHAVIORS.has(value.installBehavior as DesktopInstallBehavior)
      ? (value.installBehavior as DesktopInstallBehavior)
      : base.installBehavior,
    downloadOnMetered: value.downloadOnMetered ?? base.downloadOnMetered,
    downloadOnBattery: value.downloadOnBattery ?? base.downloadOnBattery,
  };
}

function readState(): DesktopUpdateState {
  const path = statePath();
  if (!existsSync(path)) return defaultState();
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as Partial<DesktopUpdateState>;
    const channel = CHANNELS.has(parsed.channel as DesktopUpdateChannel)
      ? (parsed.channel as DesktopUpdateChannel)
      : "stable";
    return {
      ...defaultState(),
      ...parsed,
      channel,
      preferences: sanitizePreferences(parsed.preferences, channel),
      history: Array.isArray(parsed.history) ? parsed.history.slice(0, 50) : [],
      pendingPackage: sanitizePackage(parsed.pendingPackage),
      lastKnownGoodPackage: sanitizePackage(parsed.lastKnownGoodPackage),
      rollbackPackage: sanitizePackage(parsed.rollbackPackage),
      awaitingHealthVersion:
        typeof parsed.awaitingHealthVersion === "string" ? parsed.awaitingHealthVersion : null,
      dataCompatibilityVersion: 1,
      lifecycle:
        typeof parsed.lifecycle === "string" &&
        [
          "idle",
          "checking",
          "available",
          "downloading",
          "verifying",
          "waiting_install",
          "installing",
          "validating",
          "updated",
          "failed",
          "rollback_available",
          "rolling_back",
        ].includes(parsed.lifecycle)
          ? parsed.lifecycle
          : "idle",
    };
  } catch {
    return defaultState();
  }
}

function writeState(state: DesktopUpdateState): void {
  const dir = app.getPath("userData");
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  const temporary = `${statePath()}.tmp`;
  writeFileSync(temporary, JSON.stringify(state, null, 2), "utf8");
  renameSync(temporary, statePath());
}

let releaseConfigCache: DesktopReleaseConfig | null | undefined;

function releaseConfig(): DesktopReleaseConfig | null {
  if (releaseConfigCache !== undefined) return releaseConfigCache;
  const path = join(process.resourcesPath, "update-config.json");
  try {
    const raw = readFileSync(path, "utf8");
    if (raw.length > 100_000) return (releaseConfigCache = null);
    releaseConfigCache = parseDesktopReleaseConfig(JSON.parse(raw));
  } catch {
    releaseConfigCache = null;
  }
  return releaseConfigCache;
}

function sanitizePackage(value: unknown): PendingPackage | null {
  if (!value || typeof value !== "object") return null;
  const item = value as Partial<PendingPackage>;
  if (
    typeof item.version !== "string" ||
    !CHANNELS.has(item.channel as DesktopUpdateChannel) ||
    typeof item.path !== "string" ||
    typeof item.sha256 !== "string" ||
    typeof item.packageSizeBytes !== "number" ||
    !Number.isSafeInteger(item.packageSizeBytes) ||
    item.packageSizeBytes <= 0 ||
    typeof item.downloadUrl !== "string" ||
    item.verified !== true
  ) {
    return null;
  }
  const root = resolve(packagesDir());
  const path = resolve(item.path);
  const nested = relative(root, path);
  if (nested.startsWith("..") || isAbsolute(nested)) return null;
  return {
    channel: item.channel as DesktopUpdateChannel,
    version: item.version,
    path,
    sha256: item.sha256,
    packageSizeBytes: item.packageSizeBytes,
    signature: typeof item.signature === "string" ? item.signature : null,
    verified: true,
    downloadUrl: item.downloadUrl,
  };
}

function feedUrlForChannel(channel: DesktopUpdateChannel): string | null {
  const config = releaseConfig();
  const channelFeed = config?.feeds?.[channel]?.trim();
  const raw =
    channelFeed ||
    config?.feedUrl?.trim() ||
    process.env.ORRBIT_DESKTOP_UPDATE_FEED_URL?.trim() ||
    process.env.VITE_ORRBIT_DESKTOP_UPDATE_FEED_URL?.trim() ||
    "";
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (app.isPackaged && url.protocol !== "https:") return null;
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return null;
    if (!channelFeed) {
      url.searchParams.set("channel", channel);
      url.searchParams.set("platform", process.platform);
      url.searchParams.set("arch", process.arch);
    }
    return url.toString();
  } catch {
    return null;
  }
}

function verificationPolicy(channel: DesktopUpdateChannel) {
  return desktopUpdateTrustPolicy(channel, releaseConfig(), app.isPackaged, process.platform);
}

function publicKeyPem(): string | null {
  return (
    releaseConfig()?.publicKeyPem?.trim() ||
    process.env.ORRBIT_DESKTOP_UPDATE_PUBLIC_KEY?.trim() ||
    null
  );
}

function pushHistory(
  state: DesktopUpdateState,
  entry: Omit<DesktopUpdateHistoryEntry, "id" | "at">,
): void {
  state.history = [
    {
      ...entry,
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      at: new Date().toISOString(),
    },
    ...state.history,
  ].slice(0, 50);
}

function broadcast(channel: string, payload: unknown): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(channel, payload);
  }
}

function emitStatus(state: DesktopUpdateState = readState()): DesktopUpdateStatus {
  const status = toStatus(state);
  broadcast(DESKTOP_UPDATE_CHANNELS.PROGRESS, status);
  if (status.downloadPhase === "downloading" || status.downloadPhase === "verifying") {
    desktopProgressReporter?.({
      transferred: status.downloadBytes,
      total: status.downloadTotalBytes,
      state: status.downloadTotalBytes ? "normal" : "indeterminate",
    });
  } else if (status.downloadPhase === "failed") {
    desktopProgressReporter?.({
      transferred: status.downloadBytes,
      total: status.downloadTotalBytes ?? (status.downloadBytes || 1),
      state: "error",
    });
  } else {
    desktopProgressReporter?.(null);
  }
  return status;
}

export function getDesktopUpdateStatus(): DesktopUpdateStatus {
  return toStatus(readState());
}

export function trustedUpdatePackageUrl(
  raw: string,
  feed: string,
  packaged = app.isPackaged,
): string | null {
  return trustedPackageUrl({
    raw,
    feed,
    packaged,
    platform: process.platform,
    trustedOrigins: (process.env.ORRBIT_DESKTOP_UPDATE_TRUSTED_ORIGINS ?? "")
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean)
      .concat(releaseConfig()?.trustedOrigins?.filter((item) => typeof item === "string") ?? []),
  });
}

function toStatus(state: DesktopUpdateState): DesktopUpdateStatus {
  const currentVersion = app.getVersion();
  const feedConfigured = Boolean(feedUrlForChannel(state.channel));
  const updateAvailable = Boolean(
    state.latestVersion && isNewerVersion(state.latestVersion, currentVersion),
  );
  const readyToInstall = Boolean(
    state.pendingPackage?.verified && state.pendingPackage.version !== currentVersion,
  );
  let unavailableReason: DesktopUpdateStatus["unavailableReason"] = null;
  let canInstall = false;

  if (!app.isPackaged) {
    unavailableReason = "dev_build";
  } else if (!feedConfigured) {
    unavailableReason = "feed_unconfigured";
  } else if (!publicKeyPem()) {
    unavailableReason = "trust_unconfigured";
  } else if (!updateAvailable && !readyToInstall) {
    unavailableReason = "up_to_date";
  }

  if (
    (readyToInstall || (updateAvailable && state.downloadUrl)) &&
    (!app.isPackaged || Boolean(publicKeyPem()))
  ) {
    canInstall = true;
  }

  const total = state.downloadTotalBytes;
  const percent =
    total && total > 0 ? Math.min(100, Math.round((state.downloadBytes / total) * 100)) : null;

  return {
    currentVersion,
    channel: state.channel,
    latestVersion: state.latestVersion,
    updateAvailable,
    lastCheckedAt: state.lastCheckedAt,
    releaseNotes: state.releaseNotes,
    downloadUrl: state.downloadUrl,
    canInstall,
    unavailableReason,
    feedConfigured,
    isPackaged: app.isPackaged,
    preferences: state.preferences,
    downloadPhase: state.downloadPhase,
    downloadBytes: state.downloadBytes,
    downloadTotalBytes: state.downloadTotalBytes,
    downloadPercent: percent,
    verified: Boolean(state.pendingPackage?.verified),
    readyToInstall,
    pendingInstallMode: state.pendingInstallMode,
    packagePath: state.pendingPackage?.path ?? null,
    lastError: state.lastError,
    snoozeUntil: state.snoozeUntil,
    rollbackAvailable: Boolean(
      state.awaitingHealthVersion === currentVersion &&
        state.rollbackPackage?.verified &&
        existsSync(state.rollbackPackage.path),
    ),
    awaitingStartupHealth: state.awaitingHealthVersion === currentVersion,
    lifecycle:
      state.awaitingHealthVersion === currentVersion
        ? state.rollbackPackage
          ? "rollback_available"
          : "validating"
        : state.lifecycle,
  };
}

function notifyReady(version: string): void {
  if (!Notification.isSupported()) return;
  const notification = new Notification({
    title: "Orrbit",
    body: `An Orrbit update is ready (${version}).`,
  });
  notification.on("click", () => {
    const win = BrowserWindow.getAllWindows()[0];
    if (win && !win.isDestroyed()) {
      win.show();
      win.focus();
      win.webContents.send(DESKTOP_UPDATE_CHANNELS.EVENT, {
        type: "update-ready",
        version,
      });
    }
  });
  notification.show();
  broadcast(DESKTOP_UPDATE_CHANNELS.EVENT, { type: "update-ready", version });
}

function checkForDesktopUpdate(options?: {
  manual?: boolean;
  silent?: boolean;
}): Promise<DesktopUpdateStatus> {
  if (!checkInFlight) {
    checkInFlight = runDesktopUpdateCheck(options).finally(() => {
      checkInFlight = null;
    });
  }
  return checkInFlight;
}

async function runDesktopUpdateCheck(options?: {
  manual?: boolean;
  silent?: boolean;
}): Promise<DesktopUpdateStatus> {
  const manual = options?.manual ?? false;
  const silent = options?.silent ?? false;
  const state = readState();
  const currentVersion = app.getVersion();
  const feedUrl = feedUrlForChannel(state.channel);

  state.downloadPhase = "checking";
  state.lifecycle = "checking";
  state.lastError = null;
  writeState(state);
  emitStatus(state);

  if (!feedUrl) {
    state.lastCheckedAt = new Date().toISOString();
    state.latestVersion = currentVersion;
    state.releaseNotes = null;
    state.downloadUrl = null;
    state.expectedSha256 = null;
    state.expectedSignature = null;
    state.downloadPhase = "idle";
    state.lifecycle = "idle";
    pushHistory(state, {
      action: "checked",
      channel: state.channel,
      previousVersion: currentVersion,
      targetVersion: currentVersion,
      status: "unavailable",
      detail: "feed_unconfigured",
    });
    writeState(state);
    return emitStatus(state);
  }

  try {
    const response = await fetch(feedUrl, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) {
      const diagnostic = `Feed HTTP ${response.status}`;
      throw new DesktopUpdateError(
        response.status === 404
          ? "No update feed has been published for the selected channel."
          : `The update feed request failed (HTTP ${response.status}).`,
        diagnostic,
      );
    }
    const manifestText = await response.text();
    if (manifestText.length > 1_000_000) throw new Error("Update manifest is too large");
    const parsedManifest = JSON.parse(manifestText) as unknown;
    if (!parsedManifest || typeof parsedManifest !== "object" || Array.isArray(parsedManifest)) {
      throw new Error("Update manifest is malformed");
    }
    const manifest = parsedManifest as FeedManifest;
    const manifestRecord = parsedManifest as Record<string, unknown>;
    const latest = typeof manifest.version === "string" ? manifest.version.trim() : "";
    if (!latest || !parseSemVer(latest)) throw new Error("Update manifest has an invalid version");
    const rawDownloadUrl =
      (typeof manifest.downloadUrl === "string" && manifest.downloadUrl) ||
      (typeof manifest.url === "string" && manifest.url) ||
      "";
    const trustedDownload = rawDownloadUrl
      ? trustedUpdatePackageUrl(rawDownloadUrl, feedUrl)
      : null;
    if (rawDownloadUrl && !trustedDownload) throw new Error("Untrusted update package URL");
    if (app.isPackaged) {
      const publicKey = publicKeyPem();
      if (!publicKey) throw new Error("Update signing key is not configured");
      if (!verifyDesktopManifestSignature(manifestRecord, publicKey)) {
        throw new Error("Update manifest signature is invalid");
      }
      if (manifest.product !== "orrbit") throw new Error("Update manifest is for another product");
      if (manifest.channel !== state.channel) {
        throw new Error("Update manifest channel does not match the selected channel");
      }
      if (!rawDownloadUrl) throw new Error("Update manifest is missing the package URL");
      if (!/^[a-f0-9]{64}$/i.test(manifest.sha256 ?? "")) {
        throw new Error("Update manifest is missing a valid SHA-256 checksum");
      }
      if (!manifest.signature) throw new Error("Update manifest is missing a package signature");
      if (
        !Number.isSafeInteger(manifest.packageSizeBytes) ||
        (manifest.packageSizeBytes ?? 0) <= 0
      ) {
        throw new Error("Update manifest is missing the exact package size");
      }
      if (
        !manifest.minimumSupportedVersion ||
        !parseSemVer(manifest.minimumSupportedVersion) ||
        !satisfiesMinimum(currentVersion, manifest.minimumSupportedVersion)
      ) {
        throw new Error("The installed Orrbit version is not supported by this update");
      }
      if (manifest.compatibilityVersion !== ORRBIT_API_COMPATIBILITY_VERSION) {
        throw new Error("Update is incompatible with this Orrbit API contract");
      }
      if ((manifest.dataCompatibilityVersion ?? 1) !== state.dataCompatibilityVersion) {
        throw new Error("Update requires an unsupported local data migration");
      }
      if (manifest.platform !== process.platform) {
        throw new Error("Update is for a different operating system");
      }
      if (
        manifest.arch !== process.arch ||
        !manifest.supportedArchitectures?.includes(process.arch)
      ) {
        throw new Error("Update is for a different CPU architecture");
      }
    }

    if (
      !manual &&
      wouldDowngrade(latest, currentVersion, isNewerVersion) &&
      latest !== currentVersion
    ) {
      // Never auto-apply or promote an older feed version.
      state.lastCheckedAt = new Date().toISOString();
      state.downloadPhase = "idle";
      state.lifecycle = "idle";
      pushHistory(state, {
        action: "checked",
        channel: state.channel,
        previousVersion: currentVersion,
        targetVersion: latest,
        status: "up_to_date",
        detail: "ignored_older_feed",
      });
      writeState(state);
      return emitStatus(state);
    }

    state.lastCheckedAt = new Date().toISOString();
    state.latestVersion = latest;
    state.releaseNotes =
      (typeof manifest.releaseNotes === "string" && manifest.releaseNotes) ||
      (typeof manifest.notes === "string" && manifest.notes) ||
      null;
    state.downloadUrl = trustedDownload;
    state.expectedSha256 =
      (typeof manifest.sha256 === "string" && manifest.sha256) ||
      (typeof manifest.checksum === "string" && manifest.checksum) ||
      null;
    state.expectedSignature = typeof manifest.signature === "string" ? manifest.signature : null;
    state.expectedPackageSize =
      typeof manifest.packageSizeBytes === "number" &&
      Number.isSafeInteger(manifest.packageSizeBytes) &&
      manifest.packageSizeBytes > 0
        ? manifest.packageSizeBytes
        : null;
    state.minimumFreeStorageBytes =
      typeof manifest.minimumFreeStorageBytes === "number" &&
      Number.isSafeInteger(manifest.minimumFreeStorageBytes) &&
      manifest.minimumFreeStorageBytes > 0
        ? manifest.minimumFreeStorageBytes
        : 512 * 1024 * 1024;

    const available = isNewerVersion(latest, currentVersion);
    state.downloadPhase = "idle";
    state.lifecycle = available ? "available" : "idle";
    pushHistory(state, {
      action: "checked",
      channel: state.channel,
      previousVersion: currentVersion,
      targetVersion: latest,
      status: available ? "available" : "up_to_date",
      detail: silent ? "auto" : manual ? "manual" : null,
    });
    writeState(state);

    const status = emitStatus(state);
    if (
      available &&
      canAutoDownload({
        autoDownload: state.preferences.autoDownload,
        updateAvailable: true,
        alreadyDownloaded: Boolean(state.pendingPackage?.verified),
        onBattery: powerMonitor.isOnBatteryPower(),
        metered: runtimeContext.metered,
        downloadOnBattery: state.preferences.downloadOnBattery,
        downloadOnMetered: state.preferences.downloadOnMetered,
        feedHasPackage: Boolean(state.downloadUrl && state.expectedSha256),
      })
    ) {
      void downloadDesktopUpdate({ silent: true }).catch(() => undefined);
    } else if (available && !isSnoozed(state.snoozeUntil)) {
      broadcast(DESKTOP_UPDATE_CHANNELS.EVENT, {
        type: "update-available",
        version: latest,
      });
    }
    return status;
  } catch (error) {
    state.downloadPhase = "idle";
    state.lifecycle = "failed";
    state.lastError = error instanceof Error ? error.message : "check_failed";
    pushHistory(state, {
      action: "checked",
      channel: state.channel,
      previousVersion: currentVersion,
      targetVersion: state.latestVersion,
      status: "failed",
      detail: error instanceof DesktopUpdateError ? error.diagnostic : state.lastError,
    });
    writeState(state);
    emitStatus(state);
    if (!silent) throw error;
    return toStatus(state);
  }
}

function downloadDesktopUpdate(options?: { silent?: boolean }): Promise<DesktopUpdateStatus> {
  if (!downloadInFlight) {
    downloadInFlight = runDesktopUpdateDownload(options).finally(() => {
      downloadInFlight = null;
    });
  }
  return downloadInFlight;
}

async function runDesktopUpdateDownload(options?: {
  silent?: boolean;
}): Promise<DesktopUpdateStatus> {
  const silent = options?.silent ?? false;
  const state = readState();
  if (!state.downloadUrl || !state.latestVersion) {
    throw new Error("No desktop update package available");
  }
  if (!state.expectedSha256) {
    throw new Error("Update package is missing a checksum and cannot be trusted");
  }
  const feedUrl = feedUrlForChannel(state.channel);
  if (!feedUrl || !trustedUpdatePackageUrl(state.downloadUrl, feedUrl)) {
    throw new Error("Update package URL is no longer trusted");
  }
  if (app.isPackaged && !state.expectedPackageSize) {
    throw new Error("Update package size is required");
  }
  const disk = statfsSync(packagesDir());
  const freeBytes = Number(disk.bavail) * Number(disk.bsize);
  const requiredBytes = Math.max(
    state.minimumFreeStorageBytes,
    (state.expectedPackageSize ?? 0) * 2,
  );
  if (freeBytes < requiredBytes) throw new Error("Not enough free disk space for this update");
  if (state.pendingPackage?.verified && state.pendingPackage.version === state.latestVersion) {
    return emitStatus(state);
  }

  downloadAbort = new AbortController();

  safeUnlink(state.pendingPackage?.path);
  state.pendingPackage = null;
  state.pendingInstallMode = null;
  state.downloadPhase = "downloading";
  state.lifecycle = "downloading";
  state.downloadBytes = 0;
  state.downloadTotalBytes = null;
  state.lastError = null;
  writeState(state);
  emitStatus(state);

  const targetPath = join(
    packagesDir(),
    `orrbit-${state.latestVersion}-${Date.now()}${process.platform === "win32" ? ".exe" : ".bin"}`,
  );

  try {
    const response = await fetch(state.downloadUrl, { signal: downloadAbort.signal });
    if (!response.ok || !response.body) {
      throw new Error(`Download HTTP ${response.status}`);
    }
    const totalHeader = response.headers.get("content-length");
    const total = totalHeader ? Number(totalHeader) : null;
    state.downloadTotalBytes = Number.isFinite(total) ? total : null;
    writeState(state);

    const nodeStream = Readable.fromWeb(response.body as never);
    let received = 0;
    nodeStream.on("data", (chunk: Buffer) => {
      received += chunk.length;
      state.downloadBytes = received;
      if (received % (256 * 1024) < chunk.length) {
        writeState(state);
        emitStatus(state);
      }
    });
    await pipeline(nodeStream, createWriteStream(targetPath));
    if (state.expectedPackageSize && received !== state.expectedPackageSize) {
      throw new Error("Downloaded package size does not match the manifest");
    }

    state.downloadPhase = "verifying";
    state.lifecycle = "verifying";
    state.downloadBytes = received;
    writeState(state);
    emitStatus(state);

    const verified = await verifyUpdatePackage({
      filePath: targetPath,
      expectedSha256: state.expectedSha256,
      expectedSizeBytes: state.expectedPackageSize,
      signatureBase64: state.expectedSignature,
      publicKeyPem: publicKeyPem(),
      ...verificationPolicy(state.channel),
    });

    if (!verified.ok) {
      safeUnlink(targetPath);
      state.downloadPhase = "failed";
      state.lifecycle = "failed";
      state.lastError = verified.reason;
      pushHistory(state, {
        action: "verify_failed",
        channel: state.channel,
        previousVersion: app.getVersion(),
        targetVersion: state.latestVersion,
        status: "failed",
        detail: verified.reason,
      });
      writeState(state);
      emitStatus(state);
      throw new Error(`Update verification failed: ${verified.reason}`);
    }

    state.pendingPackage = {
      channel: state.channel,
      version: state.latestVersion,
      path: targetPath,
      sha256: state.expectedSha256,
      packageSizeBytes: state.expectedPackageSize ?? received,
      signature: state.expectedSignature,
      verified: true,
      downloadUrl: state.downloadUrl,
    };
    state.downloadPhase = "ready";
    state.lifecycle = "waiting_install";
    state.lastError = null;
    pushHistory(state, {
      action: "verified",
      channel: state.channel,
      previousVersion: app.getVersion(),
      targetVersion: state.latestVersion,
      status: "ready",
      detail: silent ? "auto" : "manual",
    });

    if (state.preferences.installBehavior === "ask") {
      state.pendingInstallMode = "ask";
    } else {
      state.pendingInstallMode = state.preferences.installBehavior;
    }
    writeState(state);
    emitStatus(state);

    if (!isSnoozed(state.snoozeUntil)) {
      notifyReady(state.latestVersion);
    }
    return toStatus(state);
  } catch (error) {
    if ((error as Error)?.name === "AbortError") {
      safeUnlink(targetPath);
      state.downloadPhase = "idle";
      state.lifecycle = "available";
      writeState(state);
      return emitStatus(state);
    }
    safeUnlink(targetPath);
    state.downloadPhase = "failed";
    state.lifecycle = "failed";
    state.lastError = error instanceof Error ? error.message : "download_failed";
    pushHistory(state, {
      action: "download_failed",
      channel: state.channel,
      previousVersion: app.getVersion(),
      targetVersion: state.latestVersion,
      status: "failed",
      detail: state.lastError,
    });
    writeState(state);
    emitStatus(state);
    if (!silent) throw error;
    return toStatus(state);
  } finally {
    downloadAbort = null;
  }
}

function scheduleInstall(mode: DesktopInstallBehavior): DesktopUpdateStatus {
  const state = readState();
  if (!state.pendingPackage?.verified) {
    throw new Error("No verified update is ready to install");
  }
  state.pendingInstallMode = mode;
  state.lifecycle = "waiting_install";
  state.snoozeUntil = null;
  pushHistory(state, {
    action: "install_scheduled",
    channel: state.channel,
    previousVersion: app.getVersion(),
    targetVersion: state.pendingPackage.version,
    status: "ready",
    detail: mode,
  });
  writeState(state);
  return emitStatus(state);
}

function snoozeReadyReminder(): DesktopUpdateStatus {
  const state = readState();
  state.snoozeUntil = new Date(Date.now() + UPDATE_READY_SNOOZE_MS).toISOString();
  pushHistory(state, {
    action: "snoozed",
    channel: state.channel,
    previousVersion: app.getVersion(),
    targetVersion: state.pendingPackage?.version ?? state.latestVersion,
    status: "ready",
    detail: state.snoozeUntil,
  });
  writeState(state);
  return emitStatus(state);
}

async function runInstaller(packagePath: string): Promise<void> {
  if (process.platform === "win32") {
    await new Promise<void>((resolve, reject) => {
      const child = spawn(packagePath, [], {
        detached: true,
        stdio: "ignore",
        windowsHide: false,
      });
      child.on("error", reject);
      child.unref();
      resolve();
    });
    return;
  }
  await shell.openPath(packagePath);
}

async function applyPendingInstall(reason: "restart" | "close" | "now" | "idle"): Promise<boolean> {
  const state = readState();
  const pkg = state.pendingPackage;
  if (!pkg?.verified || !existsSync(pkg.path)) return false;
  const root = resolve(packagesDir());
  const nested = relative(root, resolve(pkg.path));
  if (nested.startsWith("..") || isAbsolute(nested)) return false;
  if (!isNewerVersion(pkg.version, app.getVersion())) {
    state.lastError = "Update is not newer than the installed version";
    writeState(state);
    return false;
  }
  const feedUrl = feedUrlForChannel(pkg.channel);
  if (!feedUrl || !trustedUpdatePackageUrl(pkg.downloadUrl, feedUrl)) {
    state.lastError = "Update package source is no longer trusted";
    writeState(state);
    return false;
  }

  // Defense-in-depth: never trust the persisted `verified` flag alone. Re-verify
  // the package on disk (checksum + optional signature) immediately before
  // executing it, so tampering with the state file or swapping the file cannot
  // lead to running an unverified installer.
  const recheck = await verifyUpdatePackage({
    filePath: pkg.path,
    expectedSha256: pkg.sha256,
    expectedSizeBytes: pkg.packageSizeBytes,
    signatureBase64: pkg.signature,
    publicKeyPem: publicKeyPem(),
    ...verificationPolicy(pkg.channel),
  });
  if (!recheck.ok) {
    safeUnlink(pkg.path);
    state.pendingPackage = null;
    state.pendingInstallMode = null;
    state.downloadPhase = "failed";
    state.lifecycle = "failed";
    state.lastError = recheck.reason;
    pushHistory(state, {
      action: "verify_failed",
      channel: pkg.channel,
      previousVersion: app.getVersion(),
      targetVersion: pkg.version,
      status: "failed",
      detail: `preinstall_${recheck.reason}`,
    });
    writeState(state);
    emitStatus(state);
    return false;
  }

  if (
    isUnsafeToRestart(runtimeContext) &&
    reason !== "close" // user explicitly closing — still prefer wait if critical
  ) {
    if (reason === "now" || reason === "idle") return false;
  }
  if (reason === "close" && isUnsafeToRestart(runtimeContext)) {
    // Keep package; install on next restart instead.
    state.pendingInstallMode = "on_restart";
    writeState(state);
    return false;
  }

  applyingOnQuit = true;
  state.lifecycle = "installing";
  broadcast(DESKTOP_UPDATE_CHANNELS.EVENT, { type: "prepare-install", version: pkg.version });
  await new Promise((resolveDelay) => setTimeout(resolveDelay, 500));
  pushHistory(state, {
    action: "install_started",
    channel: state.channel,
    previousVersion: app.getVersion(),
    targetVersion: pkg.version,
    status: "completed",
    detail: reason,
  });
  state.rollbackPackage =
    state.lastKnownGoodPackage?.version === app.getVersion() ? state.lastKnownGoodPackage : null;
  state.awaitingHealthVersion = pkg.version;
  state.pendingInstallMode = null;
  writeState(state);

  try {
    await runInstaller(pkg.path);
  } catch (error) {
    state.lastError = error instanceof Error ? error.message : "install_failed";
    state.pendingInstallMode = "ask";
    state.lifecycle = "waiting_install";
    writeState(state);
    applyingOnQuit = false;
    return false;
  }

  markRecoveryExit("update");
  app.quit();
  return true;
}

export async function markDesktopUpdateHealthy(): Promise<void> {
  const state = readState();
  if (
    state.lifecycle === "rolling_back" &&
    state.lastKnownGoodPackage?.version === app.getVersion()
  ) {
    state.lifecycle = "updated";
    state.lastError = null;
    writeState(state);
    return;
  }
  const pkg = state.pendingPackage;
  if (state.awaitingHealthVersion !== app.getVersion() || pkg?.version !== app.getVersion()) return;
  const verified = await verifyUpdatePackage({
    filePath: pkg.path,
    expectedSha256: pkg.sha256,
    expectedSizeBytes: pkg.packageSizeBytes,
    signatureBase64: pkg.signature,
    publicKeyPem: publicKeyPem(),
    ...verificationPolicy(pkg.channel),
  });
  if (!verified.ok) {
    state.lastError = `installed_package_${verified.reason}`;
    writeState(state);
    return;
  }
  const obsolete = state.lastKnownGoodPackage;
  state.lastKnownGoodPackage = pkg;
  state.pendingPackage = null;
  state.rollbackPackage = null;
  state.awaitingHealthVersion = null;
  state.downloadPhase = "idle";
  state.lifecycle = "updated";
  state.lastError = null;
  pushHistory(state, {
    action: "validated",
    channel: pkg.channel,
    previousVersion: app.getVersion(),
    targetVersion: app.getVersion(),
    status: "completed",
    detail: "startup_health_passed",
  });
  writeState(state);
  if (obsolete?.path !== pkg.path) safeUnlink(obsolete?.path);
  if (Notification.isSupported()) {
    new Notification({
      title: "Orrbit",
      body: `Orrbit was updated successfully (${app.getVersion()}).`,
    }).show();
  }
}

async function rollbackDesktopUpdate(): Promise<DesktopUpdateStatus> {
  const state = readState();
  const pkg = state.rollbackPackage;
  if (
    !pkg?.verified ||
    !existsSync(pkg.path) ||
    state.awaitingHealthVersion !== app.getVersion() ||
    state.dataCompatibilityVersion !== 1
  ) {
    throw new Error("No verified, data-compatible rollback is available");
  }
  const verified = await verifyUpdatePackage({
    filePath: pkg.path,
    expectedSha256: pkg.sha256,
    expectedSizeBytes: pkg.packageSizeBytes,
    signatureBase64: pkg.signature,
    publicKeyPem: publicKeyPem(),
    ...verificationPolicy(pkg.channel),
  });
  if (!verified.ok) throw new Error(`Rollback verification failed: ${verified.reason}`);
  pushHistory(state, {
    action: "rollback_started",
    channel: pkg.channel,
    previousVersion: app.getVersion(),
    targetVersion: pkg.version,
    status: "completed",
    detail: "startup_health_failed",
  });
  state.awaitingHealthVersion = null;
  state.pendingPackage = null;
  state.lifecycle = "rolling_back";
  writeState(state);
  markRecoveryExit("update");
  await runInstaller(pkg.path);
  app.quit();
  return toStatus(state);
}

function relaunchDesktopApp(): { ok: boolean } {
  const state = readState();
  if (state.pendingPackage?.verified) {
    state.pendingInstallMode = "on_restart";
    writeState(state);
  }
  pushHistory(state, {
    action: "relaunched",
    channel: state.channel,
    previousVersion: app.getVersion(),
    targetVersion: state.pendingPackage?.version ?? null,
    status: "completed",
    detail: null,
  });
  writeState(state);
  app.relaunch();
  app.exit(0);
  return { ok: true };
}

async function maybeInstallAtStartup(): Promise<boolean> {
  const state = readState();
  if (state.pendingInstallMode !== "on_restart") return false;
  if (!state.pendingPackage?.verified || !existsSync(state.pendingPackage.path)) {
    state.pendingInstallMode = null;
    writeState(state);
    return false;
  }

  const progressIconCandidates = [
    ...(process.resourcesPath
      ? [join(process.resourcesPath, "icon.ico"), join(process.resourcesPath, "icon.png")]
      : []),
    join(__dirname, "../../resources/icon.ico"),
    join(__dirname, "../../resources/icon.png"),
  ];
  const progressIconPath = progressIconCandidates.find((path) => existsSync(path));
  const progressIcon = progressIconPath ? nativeImage.createFromPath(progressIconPath) : undefined;
  const progress = new BrowserWindow({
    width: 420,
    height: 180,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    autoHideMenuBar: true,
    title: "Updating Orrbit",
    backgroundColor: "#0b0d12",
    ...(progressIcon && !progressIcon.isEmpty() ? { icon: progressIcon } : {}),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  progress.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  progress.webContents.on("will-navigate", (event) => {
    event.preventDefault();
  });
  const html = `<!doctype html><html><body style="margin:0;font-family:system-ui;background:#0b0d12;color:#e8eaed;display:flex;align-items:center;justify-content:center;height:100vh">
    <div style="text-align:center;padding:24px">
      <div style="font-size:16px;font-weight:600;margin-bottom:8px">Updating Orrbit</div>
      <div style="font-size:13px;opacity:.7">Installing version ${state.pendingPackage.version}…</div>
    </div></body></html>`;
  await progress.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);

  const ok = await applyPendingInstall("restart");
  if (!ok && !progress.isDestroyed()) progress.close();
  return ok;
}

export function startDesktopUpdateScheduler(): void {
  if (autoCheckTimer) return;

  const runSilentCheck = () => {
    const state = readState();
    if (
      shouldSkipAutoCheck({
        autoCheck: state.preferences.autoCheck,
        lastCheckedAt: state.lastCheckedAt,
      })
    ) {
      return;
    }
    void checkForDesktopUpdate({ silent: true }).catch(() => undefined);
  };

  setTimeout(runSilentCheck, AUTO_CHECK_STARTUP_DELAY_MS);
  autoCheckTimer = setInterval(runSilentCheck, AUTO_CHECK_INTERVAL_MS);

  if (!idleWatchTimer) {
    idleWatchTimer = setInterval(() => {
      const state = readState();
      if (state.pendingInstallMode !== "when_idle") return;
      if (!state.pendingPackage?.verified) return;
      if (isUnsafeToRestart(runtimeContext)) return;
      if (powerMonitor.getSystemIdleTime() < IDLE_INSTALL_SECONDS) return;
      void applyPendingInstall("idle");
    }, 30_000);
  }
}

export function registerDesktopUpdateLifecycle(): void {
  app.on("before-quit", (event) => {
    if (applyingOnQuit) return;
    const state = readState();
    if (state.pendingInstallMode !== "on_close") return;
    if (!state.pendingPackage?.verified) return;
    event.preventDefault();
    void applyPendingInstall("close").then((started) => {
      if (!started) app.exit(0);
    });
  });
}

export async function prepareDesktopUpdatesBeforeWindow(): Promise<void> {
  await maybeInstallAtStartup();
}

export function registerDesktopUpdateHandlers(
  ipcMain: IpcMain,
  getWindow: () => BrowserWindow | null,
): void {
  const guard = <A extends unknown[], R>(
    handler: (event: Electron.IpcMainInvokeEvent, ...args: A) => R,
  ) => trustedIpcHandler(getWindow, handler);

  ipcMain.handle(
    DESKTOP_UPDATE_CHANNELS.GET_STATUS,
    guard(() => toStatus(readState())),
  );

  ipcMain.handle(
    DESKTOP_UPDATE_CHANNELS.SET_CHANNEL,
    guard(async (_event, channel: DesktopUpdateChannel) => {
      if (!CHANNELS.has(channel)) throw new Error("Invalid update channel");
      if (
        channel === "development" &&
        app.isPackaged &&
        releaseConfig()?.allowDevelopmentChannel !== true
      ) {
        throw new Error("Development updates are restricted to internal builds");
      }
      const state = readState();
      const previous = state.channel;
      if (previous !== channel) {
        downloadAbort?.abort();
        safeUnlink(state.pendingPackage?.path);
        state.latestVersion = null;
        state.releaseNotes = null;
        state.downloadUrl = null;
        state.expectedSha256 = null;
        state.expectedSignature = null;
        state.expectedPackageSize = null;
        state.pendingPackage = null;
        state.pendingInstallMode = null;
        state.lastError = null;
        state.downloadPhase = "idle";
        state.downloadBytes = 0;
        state.downloadTotalBytes = null;
        state.lifecycle = "idle";
      }
      state.channel = channel;
      if (channel === "stable" && previous !== "stable") {
        state.preferences.autoDownload = defaultAutoDownloadForChannel(channel);
      }
      writeState(state);
      emitStatus(state);
      return checkForDesktopUpdate({ manual: true, silent: false });
    }),
  );

  ipcMain.handle(
    DESKTOP_UPDATE_CHANNELS.SET_PREFERENCES,
    guard((_event, patch: Partial<DesktopUpdatePreferences>) => {
      const state = readState();
      state.preferences = sanitizePreferences({ ...state.preferences, ...patch }, state.channel);
      writeState(state);
      return emitStatus(state);
    }),
  );

  ipcMain.handle(
    DESKTOP_UPDATE_CHANNELS.CHECK,
    guard(() => checkForDesktopUpdate({ manual: true, silent: false })),
  );
  ipcMain.handle(
    DESKTOP_UPDATE_CHANNELS.DOWNLOAD,
    guard(() => downloadDesktopUpdate({ silent: false })),
  );
  ipcMain.handle(
    DESKTOP_UPDATE_CHANNELS.INSTALL,
    guard(async () => {
      const state = readState();
      if (state.pendingPackage?.verified) {
        if (isUnsafeToRestart(runtimeContext)) {
          throw new Error("Orrbit is busy. Try again when you are not actively working.");
        }
        await applyPendingInstall("now");
        return toStatus(readState());
      }
      throw new Error("No verified desktop update is available to install");
    }),
  );

  ipcMain.handle(
    DESKTOP_UPDATE_CHANNELS.SCHEDULE_INSTALL,
    guard((_event, mode: DesktopInstallBehavior) => {
      if (!INSTALL_BEHAVIORS.has(mode)) throw new Error("Invalid install behavior");
      return scheduleInstall(mode);
    }),
  );

  ipcMain.handle(
    DESKTOP_UPDATE_CHANNELS.SNOOZE,
    guard(() => snoozeReadyReminder()),
  );
  ipcMain.handle(
    DESKTOP_UPDATE_CHANNELS.RELAUNCH,
    guard(() => relaunchDesktopApp()),
  );
  ipcMain.handle(
    DESKTOP_UPDATE_CHANNELS.GET_HISTORY,
    guard(() => readState().history),
  );
  ipcMain.handle(
    DESKTOP_UPDATE_CHANNELS.ROLLBACK,
    guard(() => rollbackDesktopUpdate()),
  );

  ipcMain.handle(
    DESKTOP_UPDATE_CHANNELS.SET_CONTEXT,
    guard((_event, patch: Partial<RuntimeContext>) => {
      runtimeContext = { ...runtimeContext, ...patch };
      return { ok: true };
    }),
  );

  ipcMain.handle(
    DESKTOP_UPDATE_CHANNELS.SET_NETWORK,
    guard((_event, patch: { metered?: boolean }) => {
      if (typeof patch?.metered === "boolean") runtimeContext.metered = patch.metered;
      return { ok: true };
    }),
  );
}
