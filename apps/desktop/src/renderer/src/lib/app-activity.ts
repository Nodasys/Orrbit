/**
 * Shared application activity helpers.
 * Priority: messaging > notifications > interactions > visible media > sync > visual work.
 */

export type AppActivityState =
  | "active"
  | "unfocused"
  | "hidden"
  | "minimized"
  | "system-suspended";

/** Window is on-screen (focused or not). Real-time + notifications stay on. */
export function isAppOccluded(state: AppActivityState): boolean {
  return state === "hidden" || state === "minimized" || state === "system-suspended";
}

/** User is looking at Orrbit — full visual quality / autoplay prefs apply. */
export function isAppFocused(state: AppActivityState): boolean {
  return state === "active";
}

/** Media playback / animated GIFs should run only while focused. */
export function allowsMediaPlayback(state: AppActivityState): boolean {
  return state === "active";
}

/** Preload media blobs / video metadata only when the window is on-screen. */
export function allowsMediaPreload(state: AppActivityState): boolean {
  return !isAppOccluded(state);
}

/** Nonessential HTTP polling (bulk jobs, update ops, presence tick). */
export function allowsNonessentialPolling(state: AppActivityState): boolean {
  return !isAppOccluded(state);
}

/** Decorative animations / rAF visual loops. */
export function allowsDecorativeVisualWork(state: AppActivityState): boolean {
  return state === "active";
}
