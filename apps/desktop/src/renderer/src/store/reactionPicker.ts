import { create } from "zustand";
import type { AnchorRect } from "../lib/anchored-popover.js";

export type ReactionConversationKind = "channel" | "dm";
export type ReactionPickerMode = "quick" | "full";

export interface ReactionPickerTarget {
  kind: ReactionConversationKind;
  conversationId: string;
  messageId: string;
  mode: ReactionPickerMode;
  anchor: AnchorRect;
}

interface ReactionPickerState {
  target: ReactionPickerTarget | null;
  openQuick: (input: Omit<ReactionPickerTarget, "mode">) => void;
  openFull: (input?: Omit<ReactionPickerTarget, "mode">) => void;
  close: () => void;
}

export const useReactionPickerStore = create<ReactionPickerState>((set, get) => ({
  target: null,
  openQuick(input) {
    set({ target: { ...input, mode: "quick" } });
  },
  openFull(input) {
    const current = get().target;
    const next = input ?? current;
    if (!next) return;
    set({ target: { ...next, mode: "full" } });
  },
  close() {
    set({ target: null });
  },
}));
