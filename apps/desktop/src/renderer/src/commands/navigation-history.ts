import { create } from "zustand";
import type { ActiveSelection } from "../store/ui.js";

interface NavEntry {
  selection: ActiveSelection;
  view: "workspace" | "dm";
}

interface NavigationHistoryState {
  past: NavEntry[];
  future: NavEntry[];
  push: (entry: NavEntry) => void;
  back: () => NavEntry | null;
  forward: () => NavEntry | null;
  canBack: () => boolean;
  canForward: () => boolean;
  reset: () => void;
}

const MAX = 50;

export const useNavigationHistoryStore = create<NavigationHistoryState>((set, get) => ({
  past: [],
  future: [],

  push(entry) {
    const { past } = get();
    const last = past[past.length - 1];
    if (
      last &&
      last.view === entry.view &&
      last.selection?.kind === entry.selection?.kind &&
      last.selection?.id === entry.selection?.id
    ) {
      return;
    }
    set({ past: [...past, entry].slice(-MAX), future: [] });
  },

  back() {
    const { past, future } = get();
    if (past.length < 2) return null;
    const current = past[past.length - 1]!;
    const previous = past[past.length - 2]!;
    set({ past: past.slice(0, -1), future: [current, ...future] });
    return previous;
  },

  forward() {
    const { past, future } = get();
    if (future.length === 0) return null;
    const [next, ...rest] = future;
    set({ past: [...past, next!], future: rest });
    return next!;
  },

  canBack() {
    return get().past.length >= 2;
  },

  canForward() {
    return get().future.length > 0;
  },

  reset() {
    set({ past: [], future: [] });
  },
}));
