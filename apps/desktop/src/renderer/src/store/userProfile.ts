import type { CompactProfileDTO, FullProfileDTO } from "@orrbit/shared";
import { create } from "zustand";
import { api } from "../lib/api.js";
import { getUserFacingErrorMessage } from "../lib/user-facing-error.js";
import { useChatStore } from "./chat.js";

export interface ProfileAnchor {
  x: number;
  y: number;
  /** The trigger's box, so the card can open beside it when there is no room below. */
  rect?: { left: number; top: number; right: number; bottom: number };
}

export function profileAnchorFromElement(element: HTMLElement): ProfileAnchor {
  const { left, top, right, bottom } = element.getBoundingClientRect();
  return { x: left, y: bottom + 4, rect: { left, top, right, bottom } };
}

interface UserProfileState {
  userId: string | null;
  anchor: ProfileAnchor | null;
  compact: CompactProfileDTO | null;
  full: FullProfileDTO | null;
  loading: boolean;
  error: string | null;
  fullOpen: boolean;
  openProfile: (userId: string, anchor: ProfileAnchor) => void;
  closeProfile: () => void;
  openFullProfile: (userId?: string) => void;
  closeFullProfile: () => void;
  refreshCompact: () => Promise<void>;
  refreshFull: () => Promise<void>;
}

async function fetchCompact(userId: string): Promise<CompactProfileDTO> {
  const workspaceId = useChatStore.getState().activeWorkspaceId;
  return api.getCompactProfile(userId, workspaceId);
}

export const useUserProfileStore = create<UserProfileState>((set, get) => ({
  userId: null,
  anchor: null,
  compact: null,
  full: null,
  loading: false,
  error: null,
  fullOpen: false,

  openProfile(userId, anchor) {
    set({ userId, anchor, compact: null, error: null, loading: true, fullOpen: false });
    void fetchCompact(userId)
      .then((compact) => {
        if (get().userId !== userId) return;
        set({ compact, loading: false });
      })
      .catch((err: unknown) => {
        if (get().userId !== userId) return;
        set({ error: getUserFacingErrorMessage(err, "profile"), loading: false });
      });
  },

  closeProfile() {
    set({
      userId: null,
      anchor: null,
      compact: null,
      error: null,
      loading: false,
      fullOpen: false,
      full: null,
    });
  },

  openFullProfile(userId) {
    const id = userId ?? get().userId;
    if (!id) return;
    set({ fullOpen: true, userId: id, loading: true, error: null });
    const workspaceId = useChatStore.getState().activeWorkspaceId;
    void api
      .getFullProfile(id, workspaceId)
      .then((full) => {
        if (get().userId !== id) return;
        set({ full, compact: full, loading: false });
      })
      .catch((err: unknown) => {
        if (get().userId !== id) return;
        set({ error: getUserFacingErrorMessage(err, "profile"), loading: false });
      });
  },

  closeFullProfile() {
    set({ fullOpen: false, full: null });
  },

  async refreshCompact() {
    const userId = get().userId;
    if (!userId) return;
    try {
      const compact = await fetchCompact(userId);
      set({ compact });
    } catch {
      /* ignore */
    }
  },

  async refreshFull() {
    const userId = get().userId;
    if (!userId || !get().fullOpen) return;
    try {
      const workspaceId = useChatStore.getState().activeWorkspaceId;
      const full = await api.getFullProfile(userId, workspaceId);
      set({ full, compact: full });
    } catch {
      /* ignore */
    }
  },
}));

export function profileAnchorFromEvent(event: React.MouseEvent): ProfileAnchor {
  return profileAnchorFromElement(event.currentTarget as HTMLElement);
}
