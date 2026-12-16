import type {
  DesktopInstallBehavior,
  DesktopUpdateStatus,
} from "../../../../preload/bridge-types.js";

export type DesktopUpdateIndicatorKind = "available" | "downloading" | "ready" | "failed";

export interface DesktopUpdatePresentation {
  kind: DesktopUpdateIndicatorKind;
  version: string | null;
  percent: number | null;
}

export const INSTALL_BEHAVIOR_TRANSLATION_KEYS: Record<DesktopInstallBehavior, string> = {
  ask: "updates.app.installBehavior.ask",
  on_close: "updates.app.installBehavior.on_close",
  on_restart: "updates.app.installBehavior.on_restart",
  when_idle: "updates.app.installBehavior.when_idle",
};

function cleanVersion(value: string | null | undefined): string | null {
  const version = value?.trim();
  return version || null;
}

export function resolveDesktopUpdateTargetVersion(
  status: DesktopUpdateStatus | null,
  eventVersion?: string | null,
): string | null {
  return cleanVersion(eventVersion) ?? cleanVersion(status?.latestVersion);
}

export function resolveDesktopUpdatePresentation(
  status: DesktopUpdateStatus | null,
  eventVersion?: string | null,
  now = Date.now(),
): DesktopUpdatePresentation | null {
  if (!status) return null;

  const snoozeUntil = status.snoozeUntil ? Date.parse(status.snoozeUntil) : Number.NaN;
  if (Number.isFinite(snoozeUntil) && snoozeUntil > now) return null;

  const version = resolveDesktopUpdateTargetVersion(status, eventVersion);
  // A failed check (offline for a moment) is not a failed update.
  if (status.downloadPhase === "failed") {
    return { kind: "failed", version, percent: null };
  }
  // Only readyToInstall knows the running version: "ready" outlives the update it was about.
  if (status.readyToInstall) {
    return { kind: "ready", version, percent: 100 };
  }
  if (status.downloadPhase === "downloading" || status.downloadPhase === "verifying") {
    return { kind: "downloading", version, percent: status.downloadPercent };
  }
  if (status.updateAvailable) {
    return { kind: "available", version, percent: null };
  }
  return null;
}
