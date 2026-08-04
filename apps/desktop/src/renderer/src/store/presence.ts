import type { DisplayPresenceStatus, ManualPresenceStatus } from "@orrbit/shared";
import { SOCKET_EVENTS } from "@orrbit/shared";
import { create } from "zustand";
import { api } from "../lib/api.js";
import { useAuthStore } from "./auth.js";
import { useChatStore } from "./chat.js";

export interface UserPresenceRecord {
  presenceStatus: DisplayPresenceStatus;
  isConnected: boolean;
  lastSeenAt: string | null;
}

interface PresenceState {
  manualStatus: ManualPresenceStatus;
  presenceMap: Record<string, UserPresenceRecord>;
  loaded: boolean;
  saving: boolean;

  // Actions
  load: () => Promise<void>;
  setStatus: (status: ManualPresenceStatus) => Promise<void>;
  updateUserPresence: (
    userId: string,
    status: DisplayPresenceStatus,
    isConnected?: boolean,
    lastSeenAt?: string | null,
  ) => void;
  getUserPresence: (userId: string) => UserPresenceRecord | undefined;
}

export const usePresenceStore = create<PresenceState>((set, get) => ({
  manualStatus: "online",
  presenceMap: {},
  loaded: false,
  saving: false,

  async load() {
    try {
      const presence = await api.getUserPresence();
      const user = useAuthStore.getState().user;
      if (user) {
        get().updateUserPresence(user.id, presence.effectiveStatus, presence.isConnected, null);
      }
      set({ manualStatus: presence.manualStatus, loaded: true });
    } catch {
      set({ loaded: true });
    }
  },

  async setStatus(status) {
    set({ saving: true });
    try {
      const presence = await api.updateUserPresence(status);
      const user = useAuthStore.getState().user;
      if (user) {
        get().updateUserPresence(user.id, presence.effectiveStatus, presence.isConnected, null);
      }
      set({ manualStatus: presence.manualStatus, loaded: true, saving: false });
    } catch {
      set({ saving: false });
      await get().load();
    }
  },

  updateUserPresence(userId, status, isConnected = true, lastSeenAt = null) {
    set((state) => ({
      presenceMap: {
        ...state.presenceMap,
        [userId]: {
          presenceStatus: status,
          isConnected,
          lastSeenAt: lastSeenAt ?? state.presenceMap[userId]?.lastSeenAt ?? null,
        },
      },
    }));

    // Mirror to Chat Store
    useChatStore.setState((state) => ({
      presence: { ...state.presence, [userId]: status },
      workspaceMembers: state.workspaceMembers.map((member) =>
        member.user.id === userId
          ? {
              ...member,
              presenceStatus: status,
              isConnected: isConnected ?? member.isConnected,
              lastSeenAt: lastSeenAt ?? member.lastSeenAt,
            }
          : member,
      ),
    }));

    // Mirror to DM Store if present
    const dmStore = (window as unknown as { __dmStore?: { getState: () => { updatePeerPresence?: (id: string, s: DisplayPresenceStatus) => void } } }).__dmStore;
    dmStore?.getState().updatePeerPresence?.(userId, status);
  },

  getUserPresence(userId) {
    return get().presenceMap[userId];
  },
}));

// Client Heartbeat Manager
let heartbeatInterval: ReturnType<typeof setInterval> | null = null;
let idleTimer: ReturnType<typeof setTimeout> | null = null;
let isIdle = false;

const IDLE_TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes

export function startClientPresenceService(socket: {
  emit: (event: string, payload?: unknown) => void;
  connected: boolean;
}): () => void {
  // 1. Heartbeat loop (every 10s)
  if (heartbeatInterval) clearInterval(heartbeatInterval);
  heartbeatInterval = setInterval(() => {
    if (socket.connected) {
      socket.emit(SOCKET_EVENTS.PRESENCE_HEARTBEAT);
    }
  }, 10_000);

  // 2. Activity / Auto-Away Tracker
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

  const activityEvents = ["mousemove", "keydown", "mousedown", "touchstart", "scroll"];
  activityEvents.forEach((event) => {
    window.addEventListener(event, resetIdleTimer, { passive: true });
  });

  resetIdleTimer();

  return () => {
    if (heartbeatInterval) clearInterval(heartbeatInterval);
    if (idleTimer) clearTimeout(idleTimer);
    activityEvents.forEach((event) => {
      window.removeEventListener(event, resetIdleTimer);
    });
  };
}
