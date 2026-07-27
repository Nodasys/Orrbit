import { create } from "zustand";
import type { ManualPresenceStatus } from "@orrbit/shared";
import { api } from "../lib/api.js";
import { useAuthStore } from "./auth.js";
import { useChatStore } from "./chat.js";

interface PresenceState {
  manualStatus: ManualPresenceStatus;
  loaded: boolean;
  saving: boolean;
  load: () => Promise<void>;
  setStatus: (status: ManualPresenceStatus) => Promise<void>;
}

function applyPresence(
  presence: Awaited<ReturnType<typeof api.getUserPresence>>,
): void {
  const user = useAuthStore.getState().user;
  if (user) {
    useChatStore.setState((state) => ({
      presence: { ...state.presence, [user.id]: presence.effectiveStatus },
    }));
  }
}

export const usePresenceStore = create<PresenceState>((set) => ({
  manualStatus: "online",
  loaded: false,
  saving: false,

  async load() {
    try {
      const presence = await api.getUserPresence();
      applyPresence(presence);
      set({ manualStatus: presence.manualStatus, loaded: true });
    } catch {
      set({ loaded: true });
    }
  },

  async setStatus(status) {
    set({ saving: true });
    try {
      const presence = await api.updateUserPresence(status);
      applyPresence(presence);
      set({ manualStatus: presence.manualStatus, loaded: true, saving: false });
    } catch {
      set({ saving: false });
      await usePresenceStore.getState().load();
    }
  },
}));
