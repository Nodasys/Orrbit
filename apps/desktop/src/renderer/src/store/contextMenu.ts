import { create } from "zustand";

export type ContextMenuAction = {
  type: "action";
  label: string;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
};

export type ContextMenuSeparator = { type: "separator" };

export type ContextMenuGroup = {
  type: "group";
  label?: string;
  items: ContextMenuEntry[];
};

export type ContextMenuEntry = ContextMenuAction | ContextMenuSeparator | ContextMenuGroup;

interface ContextMenuState {
  menu: { x: number; y: number; items: ContextMenuEntry[] } | null;
  open: (x: number, y: number, items: ContextMenuEntry[]) => void;
  close: () => void;
}

export const useContextMenuStore = create<ContextMenuState>((set) => ({
  menu: null,
  open(x, y, items) {
    set({ menu: { x, y, items } });
  },
  close() {
    set({ menu: null });
  },
}));
