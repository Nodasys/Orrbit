import { create } from "zustand";
import type { ResourcePolicy } from "../../../preload/bridge-types.js";
import { pauseAllMediaPlayback } from "../components/media/media-playback.js";
import {
  type AppActivityState,
  allowsDecorativeVisualWork,
  allowsMediaPlayback,
  allowsMediaPreload,
  allowsNonessentialPolling,
  isAppFocused,
  isAppOccluded,
} from "../lib/app-activity.js";
import { connectionManager } from "../lib/connection-manager.js";
import { setTransferConcurrency } from "../lib/transfer-scheduler.js";

const DEFAULT_POLICY: ResourcePolicy = {
  activity: "active",
  onBattery: false,
  energySaver: false,
  screenLocked: false,
  limitedNetwork: false,
  offline: false,
  safeMode: false,
  allowAnimations: true,
  allowMediaPreload: true,
  allowAutomaticDownloads: true,
  allowBackgroundPreviews: true,
  allowUpdateDownload: true,
  essentialMessaging: true,
  reasonCodes: [],
};

interface AppActivityStore {
  state: AppActivityState;
  policy: ResourcePolicy;
  setState: (state: AppActivityState) => void;
  setPolicy: (policy: ResourcePolicy) => void;
}

let suspendedAt: number | null = null;

export const useAppActivityStore = create<AppActivityStore>((set, get) => ({
  state: "active",
  policy: DEFAULT_POLICY,
  setState: (next) => {
    const prev = get().state;
    if (prev === next) return;
    set({ state: next });
    // Stop audible / animated media when leaving focused use.
    if (allowsMediaPlayback(prev) && !allowsMediaPlayback(next)) {
      pauseAllMediaPlayback();
    }
    if (next === "system-suspended") {
      suspendedAt = Date.now();
      window.dispatchEvent(new Event("orrbit:flush-drafts"));
    }
    // After OS suspend, ask the connection manager to re-sync if needed.
    if (prev === "system-suspended" && next !== "system-suspended") {
      const suspendedMs = suspendedAt === null ? 0 : Date.now() - suspendedAt;
      suspendedAt = null;
      window.dispatchEvent(new CustomEvent("orrbit:system-resume", { detail: { suspendedMs } }));
    }
  },
  setPolicy: (policy) => {
    const previous = get().policy;
    set({ policy });
    document.documentElement.classList.toggle("resource-reduced-motion", !policy.allowAnimations);
    document.documentElement.classList.toggle("resource-limited-network", policy.limitedNetwork);
    document.documentElement.classList.toggle("resource-on-battery", policy.onBattery);
    setTransferConcurrency(
      policy.limitedNetwork || policy.onBattery || policy.activity !== "active" ? 1 : 3,
    );
    if (previous.allowMediaPreload && !policy.allowMediaPreload) pauseAllMediaPlayback();
  },
}));

export function getAppActivityState(): AppActivityState {
  return useAppActivityStore.getState().state;
}

export function getResourcePolicy(): ResourcePolicy {
  return useAppActivityStore.getState().policy;
}

export function selectAllowsMediaPlayback(state: { state: AppActivityState }): boolean {
  return allowsMediaPlayback(state.state);
}

export function selectAllowsMediaPreload(state: AppActivityStore): boolean {
  return allowsMediaPreload(state.state) && state.policy.allowMediaPreload;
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
  let unsubscribePolicy: (() => void) | undefined;
  let unsubscribeConnection: (() => void) | undefined;
  let networkTimer: number | null = null;
  const bridge = window.orrbit?.activity;
  if (bridge) {
    void bridge.get().then(apply);
    unsubscribeIpc = bridge.subscribe(apply);
    void bridge.getPolicy().then((policy) => useAppActivityStore.getState().setPolicy(policy));
    unsubscribePolicy = bridge.subscribePolicy((policy) =>
      useAppActivityStore.getState().setPolicy(policy),
    );
  }

  const connection = (
    navigator as Navigator & {
      connection?: {
        saveData?: boolean;
        effectiveType?: string;
        type?: string;
        addEventListener?: (type: string, listener: () => void) => void;
        removeEventListener?: (type: string, listener: () => void) => void;
      };
    }
  ).connection;
  const pushNetwork = (degraded = false) => {
    if (!bridge) return;
    const limited = Boolean(
      connection?.saveData ||
        connection?.type === "cellular" ||
        connection?.type === "bluetooth" ||
        connection?.effectiveType === "slow-2g" ||
        connection?.effectiveType === "2g" ||
        connection?.effectiveType === "3g" ||
        degraded,
    );
    const offline = !navigator.onLine;
    if (networkTimer !== null) window.clearTimeout(networkTimer);
    networkTimer = window.setTimeout(
      () => void bridge.setNetwork({ limited, offline }),
      offline ? 0 : 5_000,
    );
  };
  const onNetwork = () => pushNetwork();
  window.addEventListener("online", onNetwork);
  window.addEventListener("offline", onNetwork);
  connection?.addEventListener?.("change", onNetwork);
  unsubscribeConnection = connectionManager.subscribe((snapshot) => {
    pushNetwork(snapshot.retryCount >= 3 || snapshot.phase === "degraded");
  });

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
    unsubscribePolicy?.();
    unsubscribeConnection?.();
    if (networkTimer !== null) window.clearTimeout(networkTimer);
    document.removeEventListener("visibilitychange", onVisibility);
    window.removeEventListener("online", onNetwork);
    window.removeEventListener("offline", onNetwork);
    connection?.removeEventListener?.("change", onNetwork);
  };
}
