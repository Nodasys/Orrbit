export type DesktopUpdateChannel = "stable" | "beta" | "development";

export type DesktopInstallBehavior = "ask" | "on_close" | "on_restart" | "when_idle";

export interface DesktopUpdatePreferences {
  autoCheck: boolean;
  autoDownload: boolean;
  installBehavior: DesktopInstallBehavior;
  downloadOnMetered: boolean;
  downloadOnBattery: boolean;
}

export const DEFAULT_DESKTOP_UPDATE_PREFERENCES: DesktopUpdatePreferences = {
  autoCheck: true,
  autoDownload: true,
  installBehavior: "ask",
  downloadOnMetered: false,
  downloadOnBattery: false,
};

/** Minimum gap between automatic checks (restart spam protection). */
export const AUTO_CHECK_MIN_GAP_MS = 30 * 60 * 1000;

/** Periodic check while Orrbit stays open. */
export const AUTO_CHECK_INTERVAL_MS = 60 * 60 * 1000;

/** A download that receives nothing for this long is dead: abort it and retry. */
export const DOWNLOAD_STALL_MS = 45 * 1000;

/** Waits between download attempts. Their count + 1 is the number of attempts. */
export const DOWNLOAD_RETRY_DELAYS_MS = [3_000, 15_000];

/** Delay after window ready before the first background check. */
export const AUTO_CHECK_STARTUP_DELAY_MS = 45 * 1000;

/** “Later” snooze before reminding about a ready update. */
export const UPDATE_READY_SNOOZE_MS = 24 * 60 * 60 * 1000;

/** System idle seconds required for when_idle install. */
export const IDLE_INSTALL_SECONDS = 10 * 60;

export function defaultAutoDownloadForChannel(channel: DesktopUpdateChannel): boolean {
  return channel === "stable";
}

export function shouldSkipAutoCheck(input: {
  autoCheck: boolean;
  lastCheckedAt: string | null;
  now?: number;
  minGapMs?: number;
}): boolean {
  if (!input.autoCheck) return true;
  if (!input.lastCheckedAt) return false;
  const last = Date.parse(input.lastCheckedAt);
  if (!Number.isFinite(last)) return false;
  const now = input.now ?? Date.now();
  const gap = input.minGapMs ?? AUTO_CHECK_MIN_GAP_MS;
  return now - last < gap;
}

export function canAutoDownload(input: {
  autoDownload: boolean;
  updateAvailable: boolean;
  alreadyDownloaded: boolean;
  onBattery: boolean;
  metered: boolean;
  downloadOnBattery: boolean;
  downloadOnMetered: boolean;
  feedHasPackage: boolean;
}): boolean {
  if (!input.autoDownload) return false;
  if (!input.updateAvailable || input.alreadyDownloaded) return false;
  if (!input.feedHasPackage) return false;
  if (input.onBattery && !input.downloadOnBattery) return false;
  if (input.metered && !input.downloadOnMetered) return false;
  return true;
}

export function isSnoozed(snoozeUntil: string | null, now = Date.now()): boolean {
  if (!snoozeUntil) return false;
  const until = Date.parse(snoozeUntil);
  return Number.isFinite(until) && now < until;
}

/** True when installing now would interrupt the user. */
export function isUnsafeToRestart(input: {
  composing: boolean;
  transferring: boolean;
  inCall: boolean;
  criticalOperation: boolean;
  instanceUpdateActive: boolean;
}): boolean {
  return (
    input.composing ||
    input.transferring ||
    input.inCall ||
    input.criticalOperation ||
    input.instanceUpdateActive
  );
}

export function wouldDowngrade(
  candidate: string,
  current: string,
  isNewer: (a: string, b: string) => boolean,
): boolean {
  if (candidate === current) return false;
  return !isNewer(candidate, current);
}

interface ReconcilablePackage {
  version: string;
  path: string;
}

interface ReconcilableState<P extends ReconcilablePackage> {
  latestVersion: string | null;
  pendingPackage: P | null;
  rollbackPackage: P | null;
  pendingInstallMode: DesktopInstallBehavior | null;
  awaitingHealthVersion: string | null;
  downloadPhase: string;
  lifecycle: string;
  lastError: string | null;
  lastInstallFailed: boolean;
}

/**
 * Squares the state left on disk by the previous run with the version now running. Without it
 * an interrupted download keeps "downloading" forever, and a finished update still looks ready.
 * Returns true when the previous install did not go through.
 */
export function reconcileUpdateState<P extends ReconcilablePackage>(
  state: ReconcilableState<P>,
  facts: {
    currentVersion: string;
    isNewer: (candidate: string, current: string) => boolean;
    fileExists: (path: string) => boolean;
  },
): boolean {
  const { currentVersion, isNewer, fileExists } = facts;
  let installFailed = false;

  if (state.awaitingHealthVersion && state.awaitingHealthVersion !== currentVersion) {
    // The installer was started but this is still another version: cancelled or failed.
    installFailed = isNewer(state.awaitingHealthVersion, currentVersion);
    state.awaitingHealthVersion = null;
  }
  // Right after an update the package stays until the startup health check promotes it.
  const validating = state.awaitingHealthVersion === currentVersion;
  if (
    state.pendingPackage &&
    !validating &&
    (!isNewer(state.pendingPackage.version, currentVersion) ||
      !fileExists(state.pendingPackage.path))
  ) {
    state.pendingPackage = null;
  }

  const ready = Boolean(state.pendingPackage) && !validating;
  if (!ready) state.pendingInstallMode = null;
  state.downloadPhase = ready ? "ready" : "idle";
  // A finished rollback is confirmed by the startup health check, like an update.
  const rolledBack =
    state.lifecycle === "rolling_back" && state.rollbackPackage?.version === currentVersion;
  if (!rolledBack) {
    state.lifecycle = validating
      ? "validating"
      : ready
        ? "waiting_install"
        : state.latestVersion && isNewer(state.latestVersion, currentVersion)
          ? "available"
          : "idle";
  }
  if (installFailed) {
    state.lastInstallFailed = true;
    state.lastError = "The last update did not finish installing. You can try again.";
    // Never loop on a failing install at every start.
    if (state.pendingInstallMode) state.pendingInstallMode = "ask";
  } else {
    state.lastError = null;
    const behind = state.latestVersion && isNewer(state.latestVersion, currentVersion);
    if (validating || !behind) state.lastInstallFailed = false;
  }
  return installFailed;
}

/**
 * NSIS flags. `/S` skips the setup wizard and `--force-run` reopens the app afterwards. After a
 * failed silent install the wizard is shown instead, so the reason is visible.
 */
export function installerArguments(options: { relaunch: boolean; silent: boolean }): string[] {
  if (!options.silent) return ["--updated"];
  return options.relaunch ? ["--updated", "/S", "--force-run"] : ["--updated", "/S"];
}
