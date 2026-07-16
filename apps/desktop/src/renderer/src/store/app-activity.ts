import { create } from "zustand";
import {
  allowsDecorativeVisualWork,
  allowsMediaPlayback,
  allowsMediaPreload,
  allowsNonessentialPolling,
  isAppFocused,
  isAppOccluded,
  type AppActivityState,
} from "../lib/app-activity.js";
import { pauseAllMediaPlayback } from "../components/media/media-playback.js";

interface AppActivityStore {
  state: AppActivityState;
  setState: (state: AppActivityState) => void;
}

export const useAppActivityStore = create<AppActivityStore>((set, get) => ({
  state: "active",
  setState: (next) => {
    const prev = get().state;
    if (prev === next) return;
    set({ state: next });
    // Stop audible / animated media when leaving focused use.
    if (allowsMediaPlayback(prev) && !allowsMediaPlayback(next)) {
      pauseAllMediaPlayback();
    }
    // After OS suspend, ask the connection manager to re-sync if needed.
    if (prev === "system-suspended" && next !== "system-suspended") {
      window.dispatchEvent(new Event("orrbit:system-resume"));
    }
  },
}));

export function getAppActivityState(): AppActivityState {
  return useAppActivityStore.getState().state;
}

export function selectAllowsMediaPlayback(state: { state: AppActivityState }): boolean {
  return allowsMediaPlayback(state.state);
}

export function selectAllowsMediaPreload(state: { state: AppActivityState }): boolean {
  return allowsMediaPreload(state.state);
}

export function selectAllowsNonessentialPolling(state: { state: AppActivityState }): boolean {
  return allowsNonessentialPolling(state.state);
}

export function selectIsAppOccluded(state: { state: AppActivityState }): boolean {
  return isAppOccluded(state.state);
}

export function selectIsAppFocused(state: { state: AppActivityState }): boolean {
  return isAppFocused(state.state);
}

export function selectAllowsDecorativeVisualWork(state: { state: AppActivityState }): boolean {
  return allowsDecorativeVisualWork(state.state);
}

/**
 * Subscribe to Electron activity IPC + document visibility fallback.
 * Call once at app boot. Keeps the socket/notification path untouched.
 */
export function startAppActivityBridge(): () => void {
  const apply = (next: AppActivityState) => {
    useAppActivityStore.getState().setState(next);
  };

  let unsubscribeIpc: (() => void) | undefined;
  const bridge = window.orrbit?.activity;
  if (bridge) {
    void bridge.get().then(apply);
    unsubscribeIpc = bridge.subscribe(apply);
  }

  const onVisibility = () => {
    // Fallback when main-process events are unavailable (e.g. web preview).
    if (!bridge) {
      apply(document.visibilityState === "visible" ? "active" : "hidden");
      return;
    }
    // Occlusion from Page Visibility still matters (e.g. virtual desktop).
    if (document.visibilityState === "hidden") {
      const current = getAppActivityState();
      if (current === "active" || current === "unfocused") {
        apply("hidden");
      }
    } else {
      void bridge.get().then(apply);
    }
  };

  document.addEventListener("visibilitychange", onVisibility);
  onVisibility();

  return () => {
    unsubscribeIpc?.();
    document.removeEventListener("visibilitychange", onVisibility);
  };
}
