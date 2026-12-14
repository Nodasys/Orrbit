import { create } from "zustand";

/** Panels whose width the user can drag. Bounds keep the centre column usable. */
export const PANEL_BOUNDS = {
  navigation: { default: 248, min: 200, max: 420 },
  conversations: { default: 300, min: 240, max: 480 },
  members: { default: 260, min: 220, max: 400 },
  thread: { default: 360, min: 300, max: 640 },
  context: { default: 288, min: 240, max: 480 },
  dmList: { default: 300, min: 240, max: 480 },
  dmSide: { default: 340, min: 280, max: 560 },
} as const;

export type ResizablePanelId = keyof typeof PANEL_BOUNDS;

const STORAGE_KEY = "orrbit.panelWidths.v1";

export function clampPanelWidth(id: ResizablePanelId, width: number): number {
  const bounds = PANEL_BOUNDS[id];
  return Math.round(Math.min(bounds.max, Math.max(bounds.min, width)));
}

function readStoredWidths(): Partial<Record<ResizablePanelId, number>> {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const widths: Partial<Record<ResizablePanelId, number>> = {};
    for (const id of Object.keys(PANEL_BOUNDS) as ResizablePanelId[]) {
      const value = parsed[id];
      if (typeof value === "number" && Number.isFinite(value)) {
        widths[id] = clampPanelWidth(id, value);
      }
    }
    return widths;
  } catch {
    return {};
  }
}

interface PanelWidthState {
  widths: Partial<Record<ResizablePanelId, number>>;
  setWidth: (id: ResizablePanelId, width: number) => void;
  resetWidth: (id: ResizablePanelId) => void;
  resetAll: () => void;
}

let persistTimer: ReturnType<typeof setTimeout> | null = null;
function persist(widths: Partial<Record<ResizablePanelId, number>>) {
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    try {
      globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(widths));
    } catch {
      // Storage full or unavailable: widths simply reset next launch.
    }
  }, 200);
}

export const usePanelWidthStore = create<PanelWidthState>((set, get) => ({
  widths: readStoredWidths(),
  setWidth: (id, width) => {
    const widths = { ...get().widths, [id]: clampPanelWidth(id, width) };
    set({ widths });
    persist(widths);
  },
  resetAll: () => {
    set({ widths: {} });
    persist({});
  },
  resetWidth: (id) => {
    const widths = { ...get().widths };
    delete widths[id];
    set({ widths });
    persist(widths);
  },
}));

export function usePanelWidth(id: ResizablePanelId): number {
  return usePanelWidthStore((state) => state.widths[id] ?? PANEL_BOUNDS[id].default);
}
