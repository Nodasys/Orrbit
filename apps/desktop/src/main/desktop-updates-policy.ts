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
export const AUTO_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;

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
