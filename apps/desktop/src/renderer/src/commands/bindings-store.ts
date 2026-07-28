import { create } from "zustand";
import type { CommandBindingOverride, KeyChord } from "./types.js";
import {
  exportBindingsDocument,
  migrateOverrides,
  parseBindingsDocument,
} from "./bindings.js";
import { listCommands } from "./registry.js";

const STORAGE_KEY = "orrbit.commandBindings.v1";

interface CommandBindingsState {
  overrides: CommandBindingOverride[];
  recentCommandIds: string[];
  hydrate: () => void;
  setOverride: (commandId: string, chord: KeyChord | null) => void;
  clearOverride: (commandId: string) => void;
  resetCommand: (commandId: string) => void;
  resetCategory: (category: string) => void;
  resetAll: () => void;
  importDocument: (raw: unknown) => { ok: true } | { ok: false; error: string };
  exportDocument: () => string;
  pushRecent: (commandId: string) => void;
  clearRecent: () => void;
}

function readLocal(): CommandBindingOverride[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    return migrateOverrides(parseBindingsDocument(JSON.parse(raw)).overrides);
  } catch {
    return [];
  }
}

function writeLocal(overrides: CommandBindingOverride[]): void {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(exportBindingsDocument(overrides)),
    );
  } catch {
    /* ignore */
  }
}

export const useCommandBindingsStore = create<CommandBindingsState>((set, get) => ({
  overrides: [],
  recentCommandIds: [],

  hydrate() {
    set({ overrides: readLocal() });
  },

  setOverride(commandId, chord) {
    const without = get().overrides.filter((item) => item.commandId !== commandId);
    const overrides = [...without, { commandId, chord }];
    writeLocal(overrides);
    set({ overrides });
  },

  clearOverride(commandId) {
    get().setOverride(commandId, null);
  },

  resetCommand(commandId) {
    const overrides = get().overrides.filter((item) => item.commandId !== commandId);
    writeLocal(overrides);
    set({ overrides });
  },

  resetCategory(category) {
    const ids = new Set(
      listCommands().filter((c) => c.category === category).map((c) => c.id),
    );
    const overrides = get().overrides.filter((item) => !ids.has(item.commandId));
    writeLocal(overrides);
    set({ overrides });
  },

  resetAll() {
    writeLocal([]);
    set({ overrides: [] });
  },

  importDocument(raw) {
    try {
      const doc = parseBindingsDocument(raw);
      if (doc.version > 1) {
        return { ok: false, error: "Unsupported shortcuts file version." };
      }
      const overrides = migrateOverrides(doc.overrides);
      writeLocal(overrides);
      set({ overrides });
      return { ok: true };
    } catch {
      return { ok: false, error: "Invalid shortcuts file." };
    }
  },

  exportDocument() {
    return JSON.stringify(exportBindingsDocument(get().overrides), null, 2);
  },

  pushRecent(commandId) {
    const recentCommandIds = [
      commandId,
      ...get().recentCommandIds.filter((id) => id !== commandId),
    ].slice(0, 12);
    set({ recentCommandIds });
  },
  clearRecent() {
    set({ recentCommandIds: [] });
  },
}));
