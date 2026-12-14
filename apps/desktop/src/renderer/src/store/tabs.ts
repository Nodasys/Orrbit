import { create } from "zustand";
import { useChatStore } from "./chat.js";
import type { ActiveSelection, AppView } from "./ui.js";
import { useUiStore } from "./ui.js";

/**
 * One Chrome-style tab. The rest of the app still reads `useUiStore`;
 * switching a tab writes that location back.
 */
export interface AppTab {
  id: string;
  view: AppView;
  selection: ActiveSelection | null;
  settingsSection: string;
  workspaceId: string | null;
}

interface ClickLike {
  button?: number;
  ctrlKey?: boolean;
  metaKey?: boolean;
  preventDefault?: () => void;
}

interface TabsState {
  tabs: AppTab[];
  activeId: string;
  /** Next location change opens a tab instead of replacing the current one. */
  armed: boolean;
  /** Ignore location echoes while a tab switch is writing the stores. */
  restoring: boolean;
  openTab: () => void;
  closeTab: (id: string) => Promise<void>;
  activateTab: (id: string) => Promise<void>;
  cycle: (delta: number) => Promise<void>;
  moveTab: (id: string, toIndex: number) => void;
  armNewTab: () => void;
  settleArmed: () => void;
  syncFromUi: () => void;
  reset: () => void;
}

/** ponytail: drop the oldest inactive tab past this. Raise the cap if sessions get longer. */
const MAX_TABS = 20;

let seq = 0;

function newTabId(): string {
  seq += 1;
  return `tab-${seq}`;
}

function homeTab(): AppTab {
  return {
    id: newTabId(),
    view: "home",
    selection: null,
    settingsSection: "account.myAccount",
    workspaceId: null,
  };
}

/** How far a resting tab slides while another is dragged across it. */
export function tabDragShift(index: number, from: number, to: number, step: number): number {
  if (index === from || step === 0 || from === to) return 0;
  if (from < to && index > from && index <= to) return -step;
  if (to < from && index >= to && index < from) return step;
  return 0;
}

/** Slot the pointer is over, in steps of one tab plus the gap. */
export function tabDragTarget(from: number, deltaX: number, step: number, count: number): number {
  if (count <= 1 || step <= 0) return from;
  const next = from + Math.round(deltaX / step);
  return Math.min(count - 1, Math.max(0, next));
}

/** Insertion index while dragging, using the other tabs' midpoints. */
export function tabInsertIndex(
  clientX: number,
  slots: Array<{ left: number; width: number }>,
): number {
  let index = 0;
  for (const slot of slots) {
    if (clientX > slot.left + slot.width / 2) index += 1;
  }
  return index;
}

function selectionKey(selection: ActiveSelection | null): string {
  if (!selection) return "";
  return `${selection.kind}:${selection.id ?? ""}`;
}

function samePlace(
  a: AppTab,
  b: Pick<AppTab, "view" | "selection" | "settingsSection" | "workspaceId">,
): boolean {
  if (a.view !== b.view) return false;
  if (selectionKey(a.selection) !== selectionKey(b.selection)) return false;
  if (a.view === "settings" && a.settingsSection !== b.settingsSection) return false;
  if (a.view === "workspace" && a.workspaceId !== b.workspaceId) return false;
  return true;
}

function trim(tabs: AppTab[], activeId: string): AppTab[] {
  const next = [...tabs];
  while (next.length > MAX_TABS) {
    const index = next.findIndex((tab) => tab.id !== activeId);
    if (index < 0) break;
    next.splice(index, 1);
  }
  return next;
}

function readLocation(): Pick<AppTab, "view" | "selection" | "settingsSection" | "workspaceId"> {
  const ui = useUiStore.getState();
  return {
    view: ui.activeView,
    selection: ui.activeSelection,
    settingsSection: ui.settingsSection,
    workspaceId: useChatStore.getState().activeWorkspaceId,
  };
}

function applyLocation(tab: AppTab): void {
  const ui = useUiStore.getState();
  if (tab.view === "home") {
    ui.selectHome();
    return;
  }
  if (tab.view === "settings") {
    ui.openSettings(tab.settingsSection);
    return;
  }
  if (tab.view === "dm") {
    ui.selectDm(tab.selection?.kind === "dm" ? tab.selection.id : null);
    return;
  }
  if (tab.selection?.kind === "channel") {
    ui.selectChannel(tab.selection.id);
    return;
  }
  if (tab.selection?.kind === "conversation") {
    ui.selectConversation(tab.selection.id);
    return;
  }
  useUiStore.setState({ activeView: "workspace", activeSelection: null });
}

async function hydrate(tab: AppTab): Promise<void> {
  try {
    if (tab.view === "workspace" && tab.workspaceId) {
      const chat = useChatStore.getState();
      if (chat.activeWorkspaceId !== tab.workspaceId) {
        await chat.selectWorkspace(tab.workspaceId);
      }
      if (tab.selection?.kind === "channel") {
        await useChatStore.getState().selectChannel(tab.selection.id);
      }
    }
    if (tab.view === "dm" && tab.selection?.kind === "dm" && tab.selection.id) {
      const { useDmStore } = await import("./dm.js");
      const dm = useDmStore.getState();
      if (dm.activeConversationId !== tab.selection.id) {
        await dm.openConversation(tab.selection.id);
      }
    }
    if (tab.selection?.kind === "conversation" && tab.selection.id) {
      const { useConversationStore } = await import("./conversations.js");
      const conversations = useConversationStore.getState();
      if (conversations.selectedConversationId !== tab.selection.id) {
        await conversations.selectConversation(tab.selection.id);
      }
    }
  } catch {
    /* The tab already shows this place; the view surfaces its own load error. */
  }
}

const first = homeTab();

export const useTabsStore = create<TabsState>((set, get) => ({
  tabs: [first],
  activeId: first.id,
  armed: false,
  restoring: false,

  openTab() {
    const tab = homeTab();
    set({ restoring: true, armed: false });
    set((state) => ({
      tabs: trim([...state.tabs, tab], tab.id),
      activeId: tab.id,
    }));
    useUiStore.getState().selectHome();
    set({ restoring: false });
  },

  async closeTab(id) {
    const { tabs, activeId } = get();
    if (tabs.length <= 1) {
      const only = { ...tabs[0]!, view: "home" as const, selection: null, workspaceId: null };
      set({ restoring: true, tabs: [only], activeId: only.id, armed: false });
      useUiStore.getState().selectHome();
      set({ restoring: false });
      return;
    }
    const index = tabs.findIndex((tab) => tab.id === id);
    if (index < 0) return;
    const nextTabs = tabs.filter((tab) => tab.id !== id);
    if (id !== activeId) {
      set({ tabs: nextTabs });
      return;
    }
    const neighbor = nextTabs[Math.min(index, nextTabs.length - 1)]!;
    // Keep the closed id active until activateTab applies the neighbor, or the
    // early-return in activateTab would skip restoring that location.
    set({ tabs: nextTabs });
    await get().activateTab(neighbor.id);
  },

  async activateTab(id) {
    const tab = get().tabs.find((item) => item.id === id);
    if (!tab || tab.id === get().activeId) return;
    set({ restoring: true, activeId: id, armed: false });
    try {
      applyLocation(tab);
      await hydrate(tab);
      applyLocation(tab);
    } finally {
      if (get().activeId === id) set({ restoring: false });
    }
  },

  moveTab(id, toIndex) {
    const { tabs } = get();
    const from = tabs.findIndex((tab) => tab.id === id);
    if (from < 0 || from === toIndex || toIndex < 0 || toIndex >= tabs.length) return;
    const next = tabs.slice();
    const [tab] = next.splice(from, 1);
    next.splice(toIndex, 0, tab!);
    set({ tabs: next });
  },

  async cycle(delta) {
    const { tabs, activeId } = get();
    if (tabs.length < 2) return;
    const index = tabs.findIndex((tab) => tab.id === activeId);
    const next = tabs[(index + delta + tabs.length) % tabs.length];
    if (next) await get().activateTab(next.id);
  },

  armNewTab() {
    set({ armed: true });
  },

  settleArmed() {
    if (!get().armed) return;
    const { tabs, activeId } = get();
    const current = tabs.find((tab) => tab.id === activeId);
    if (!current) {
      set({ armed: false });
      return;
    }
    const tab = { ...current, id: newTabId() };
    set({
      armed: false,
      tabs: trim([...tabs, tab], tab.id),
      activeId: tab.id,
    });
  },

  syncFromUi() {
    if (get().restoring) return;
    const located = readLocation();
    const { tabs, activeId, armed } = get();
    const current = tabs.find((tab) => tab.id === activeId);
    if (!current) return;
    const placeChanged = !samePlace(current, located);
    if (!placeChanged) {
      if (
        current.workspaceId === located.workspaceId &&
        current.settingsSection === located.settingsSection
      ) {
        return;
      }
      set({
        tabs: tabs.map((tab) => (tab.id === activeId ? { ...tab, ...located } : tab)),
      });
      return;
    }
    if (armed) {
      const tab = { id: newTabId(), ...located };
      set({
        armed: false,
        tabs: trim([...tabs, tab], tab.id),
        activeId: tab.id,
      });
      return;
    }
    set({
      tabs: tabs.map((tab) => (tab.id === activeId ? { ...tab, ...located, id: tab.id } : tab)),
    });
  },

  reset() {
    const tab = homeTab();
    set({ tabs: [tab], activeId: tab.id, armed: false, restoring: false });
  },
}));

let bound = false;

export function bindTabLocationSync(): void {
  if (bound) return;
  bound = true;
  useUiStore.subscribe(() => {
    useTabsStore.getState().syncFromUi();
  });
}

bindTabLocationSync();

export function wantsNewTab(event: ClickLike): boolean {
  return event.button === 1 || Boolean(event.ctrlKey || event.metaKey);
}

export async function runWithNewTab(
  event: ClickLike,
  navigate: () => void | Promise<void>,
): Promise<void> {
  const fresh = wantsNewTab(event);
  if (fresh) {
    event.preventDefault?.();
    useTabsStore.getState().armNewTab();
  }
  await navigate();
  if (fresh) useTabsStore.getState().settleArmed();
}

export function newTabClickProps(navigate: () => void | Promise<void>): {
  onMouseDown: (event: ClickLike) => void;
  onClick: (event: ClickLike) => void;
  onAuxClick: (event: ClickLike) => void;
} {
  return {
    onMouseDown(event) {
      if (event.button === 1) event.preventDefault?.();
    },
    onClick(event) {
      void runWithNewTab(event, navigate);
    },
    onAuxClick(event) {
      if (event.button === 1) void runWithNewTab(event, navigate);
    },
  };
}
