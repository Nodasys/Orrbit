import type { DisplayPresenceStatus, ManualPresenceStatus } from "@orrbit/shared";
import { SOCKET_EVENTS } from "@orrbit/shared";
import { create } from "zustand";
import { api } from "../lib/api.js";
import { socketManager } from "../lib/socket.js";
import { getUserFacingErrorMessage } from "../lib/user-facing-error.js";
import { useAuthStore } from "./auth.js";
import { useChatStore } from "./chat.js";
import { useDmStore } from "./dm.js";

export interface UserPresenceRecord {
  presenceStatus: DisplayPresenceStatus;
  isConnected: boolean;
  lastSeenAt: string | null;
  /** Server monotonic revision; higher always wins. */
  revision: number;
}

interface PresenceState {
  manualStatus: ManualPresenceStatus;
  presenceMap: Record<string, UserPresenceRecord>;
  loaded: boolean;
  saving: boolean;
  saveError: string | null;
  transportGeneration: number;

  load: () => Promise<void>;
  setStatus: (status: ManualPresenceStatus) => Promise<void>;
  applyPresenceEvent: (payload: {
    userId: string;
    presenceStatus: DisplayPresenceStatus;
    isConnected?: boolean;
    lastSeenAt?: string | null;
    revision?: number;
  }) => void;
  hydrateFromDto: (
    userId: string,
    status: DisplayPresenceStatus,
    isConnected?: boolean,
    lastSeenAt?: string | null,
    revision?: number,
  ) => void;
  getUserPresence: (userId: string) => UserPresenceRecord | undefined;
  reset: () => void;
}

function mirrorToSurfaces(
  userId: string,
  status: DisplayPresenceStatus,
  isConnected: boolean,
  lastSeenAt: string | null,
): void {
  useChatStore.setState((state) => ({
    presence: { ...state.presence, [userId]: status },
    workspaceMembers: state.workspaceMembers.map((member) =>
      member.user.id === userId
        ? {
            ...member,
            presenceStatus: status,
            isConnected,
            lastSeenAt: lastSeenAt ?? member.lastSeenAt,
          }
        : member,
    ),
  }));
  useDmStore.getState().updatePeerPresence(userId, status);
}

export const usePresenceStore = create<PresenceState>((set, get) => ({
  manualStatus: "online",
  presenceMap: {},
  loaded: false,
  saving: false,
  saveError: null,
  transportGeneration: 0,

  async load() {
    try {
      const presence = await api.getUserPresence();
      const user = useAuthStore.getState().user;
      if (user) {
        get().applyPresenceEvent({
          userId: user.id,
          presenceStatus: presence.effectiveStatus,
          isConnected: presence.isConnected,
          lastSeenAt: null,
          revision: presence.revision ?? 0,
        });
      }
      set({ manualStatus: presence.manualStatus, loaded: true, saveError: null });
    } catch {
      set({ loaded: true });
    }
  },

  async setStatus(status) {
    set({ saving: true, saveError: null });
    try {
      const presence = await api.updateUserPresence(status);
      const user = useAuthStore.getState().user;
      if (user) {
        get().applyPresenceEvent({
          userId: user.id,
          presenceStatus: presence.effectiveStatus,
          isConnected: presence.isConnected,
          lastSeenAt: null,
          revision: presence.revision ?? Date.now(),
        });
      }
      set({
        manualStatus: presence.manualStatus,
        loaded: true,
        saving: false,
        saveError: null,
      });
    } catch (error) {
      set({
        saving: false,
        saveError: getUserFacingErrorMessage(error, "settings"),
      });
      await get().load();
    }
  },

  applyPresenceEvent(payload) {
    const revision = payload.revision ?? 0;
    const existing = get().presenceMap[payload.userId];
    if (existing && existing.revision > revision) {
      return;
    }

    const isConnected = payload.isConnected ?? payload.presenceStatus !== "offline";
    const lastSeenAt = payload.lastSeenAt ?? existing?.lastSeenAt ?? null;
    const next: UserPresenceRecord = {
      presenceStatus: payload.presenceStatus,
      isConnected,
      lastSeenAt,
      revision,
    };

    set((state) => ({
      presenceMap: {
        ...state.presenceMap,
        [payload.userId]: next,
      },
    }));

    mirrorToSurfaces(payload.userId, next.presenceStatus, next.isConnected, next.lastSeenAt);
  },

  hydrateFromDto(
    userId,
    status,
    isConnected = status !== "offline",
    lastSeenAt = null,
    revision = 0,
  ) {
    const existing = get().presenceMap[userId];
    if (existing && existing.revision > revision) return;
    get().applyPresenceEvent({
      userId,
      presenceStatus: status,
      isConnected,
      lastSeenAt,
      revision,
    });
  },

  getUserPresence(userId) {
    return get().presenceMap[userId];
  },

  reset() {
    set({
      manualStatus: "online",
      presenceMap: {},
      loaded: false,
      saving: false,
      saveError: null,
      transportGeneration: 0,
    });
  },
}));

/** Canonical selector: live presence wins over DTO bootstrap values. */
export function selectDisplayPresence(
  userId: string | null | undefined,
  fallback: DisplayPresenceStatus | null | undefined = "offline",
): DisplayPresenceStatus {
  if (!userId) return fallback ?? "offline";
  return usePresenceStore.getState().presenceMap[userId]?.presenceStatus ?? fallback ?? "offline";
}

export function useDisplayPresence(
  userId: string | null | undefined,
  fallback: DisplayPresenceStatus | null | undefined = "offline",
): DisplayPresenceStatus {
  return usePresenceStore((state) => {
    if (!userId) return fallback ?? "offline";
    return state.presenceMap[userId]?.presenceStatus ?? fallback ?? "offline";
  });
}

export function useSelfPresence(): {
  manualStatus: ManualPresenceStatus;
  effectiveStatus: DisplayPresenceStatus;
  isConnected: boolean;
  saving: boolean;
  saveError: string | null;
} {
  const userId = useAuthStore((s) => s.user?.id);
  const manualStatus = usePresenceStore((s) => s.manualStatus);
  const saving = usePresenceStore((s) => s.saving);
  const saveError = usePresenceStore((s) => s.saveError);
  const record = usePresenceStore((s) => (userId ? s.presenceMap[userId] : undefined));
  return {
    manualStatus,
    effectiveStatus: record?.presenceStatus ?? "offline",
    isConnected: record?.isConnected ?? false,
    saving,
    saveError,
  };
}

// Client activity + optional diagnostic heartbeat. Connectivity leases are
// renewed server-side while the Socket.IO transport is owned by the API.
let heartbeatInterval: ReturnType<typeof setInterval> | null = null;
let idleTimer: ReturnType<typeof setTimeout> | null = null;
let isIdle = false;
let presenceSocketBound = false;

const IDLE_TIMEOUT_MS = 5 * 60 * 1000;
/** Diagnostic only — server renews leases every 10s regardless of this timer. */
const DIAGNOSTIC_HEARTBEAT_MS = 25_000;

export function startClientPresenceService(socket: {
  emit: (event: string, payload?: unknown) => void;
  connected: boolean;
}): () => void {
  if (heartbeatInterval) clearInterval(heartbeatInterval);
  heartbeatInterval = setInterval(() => {
    if (socket.connected) {
      socket.emit(SOCKET_EVENTS.PRESENCE_HEARTBEAT);
    }
  }, DIAGNOSTIC_HEARTBEAT_MS);

  const resetIdleTimer = () => {
    if (isIdle && socket.connected) {
      isIdle = false;
      socket.emit(SOCKET_EVENTS.PRESENCE_ACTIVITY_UPDATE, { activityState: "active" });
    }

    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      if (!isIdle && socket.connected) {
        isIdle = true;
        socket.emit(SOCKET_EVENTS.PRESENCE_ACTIVITY_UPDATE, { activityState: "idle" });
      }
    }, IDLE_TIMEOUT_MS);
  };

  const onVisible = () => {
    if (document.visibilityState !== "visible") return;
    if (!socket.connected) return;
    // Reassert activity on return from background — never requires Ctrl+R.
    isIdle = false;
    socket.emit(SOCKET_EVENTS.PRESENCE_ACTIVITY_UPDATE, { activityState: "active" });
    socket.emit(SOCKET_EVENTS.PRESENCE_HEARTBEAT);
    resetIdleTimer();
    void usePresenceStore.getState().load();
  };

  const activityEvents = ["mousemove", "keydown", "mousedown", "touchstart", "scroll"];
  activityEvents.forEach((event) => {
    window.addEventListener(event, resetIdleTimer, { passive: true });
  });
  document.addEventListener("visibilitychange", onVisible);
  window.addEventListener("focus", onVisible);
  window.addEventListener("orrbit:system-resume", onVisible);

  resetIdleTimer();
  if (socket.connected) {
    socket.emit(SOCKET_EVENTS.PRESENCE_HEARTBEAT);
  }

  return () => {
    if (heartbeatInterval) clearInterval(heartbeatInterval);
    heartbeatInterval = null;
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = null;
    activityEvents.forEach((event) => {
      window.removeEventListener(event, resetIdleTimer);
    });
    document.removeEventListener("visibilitychange", onVisible);
    window.removeEventListener("focus", onVisible);
    window.removeEventListener("orrbit:system-resume", onVisible);
  };
}

/** Bind once: canonical realtime presence listener with generation guards. */
export function ensurePresenceSocketBinding(): () => void {
  if (presenceSocketBound) return () => undefined;
  presenceSocketBound = true;

  const detach = socketManager.bindSocket("presence", (socket, generation) => {
    usePresenceStore.setState({ transportGeneration: generation });

    const onPresence = (payload: {
      userId: string;
      presenceStatus: DisplayPresenceStatus;
      isConnected?: boolean;
      lastSeenAt?: string | null;
      revision?: number;
    }) => {
      if (generation !== socketManager.currentGeneration) return;
      usePresenceStore.getState().applyPresenceEvent(payload);
    };

    socket.on(SOCKET_EVENTS.PRESENCE_UPDATED, onPresence);
    void usePresenceStore.getState().load();

    return () => {
      socket.off(SOCKET_EVENTS.PRESENCE_UPDATED, onPresence);
    };
  });

  return () => {
    detach();
    presenceSocketBound = false;
  };
}
