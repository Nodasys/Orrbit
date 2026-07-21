import { create } from "zustand";

interface CommandPaletteState {
  open: boolean;
  query: string;
  openPalette: (query?: string) => void;
  closePalette: () => void;
  setQuery: (query: string) => void;
}

export const useCommandPaletteStore = create<CommandPaletteState>((set) => ({
  open: false,
  query: "",
  openPalette(query = "") {
    set({ open: true, query });
  },
  closePalette() {
    set({ open: false, query: "" });
  },
  setQuery(query) {
    set({ query });
  },
}));
