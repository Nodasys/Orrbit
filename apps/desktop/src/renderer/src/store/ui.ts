import { create } from "zustand";
import type { MachineSettings } from "../../../preload/bridge-types.js";

export type ActiveSelection =
  | { kind: "channel"; id: string }
  | { kind: "conversation"; id: string }
  | { kind: "dm"; id: string | null };

export type RightPanelView = "details" | "participants" | "activity";
export type AppView = "home" | "workspace" | "settings" | "dm";
export type SettingsSectionId = string;

interface UiState {
  activeView: AppView;
  settingsSection: SettingsSectionId;
  settingsMobilePane: "nav" | "content";
  /** Phones and narrow windows show one pane at a time: the lists, or what is open. */
  mobilePane: "list" | "main";
  activeSelection: ActiveSelection | null;
  isFilterPanelOpen: boolean;
  workspaceSearchOpen: boolean;
  isRightPanelOpen: boolean;
  rightPanelView: RightPanelView;
  operationsDeskCollapsed: boolean;
  conversationsPanelCollapsed: boolean;
  conversationsPanelPreferenceSet: boolean;
  createChannelOpen: boolean;
  userMenuOpen: boolean;
  dmSearchOpen: boolean;
  dmCreateGroupOpen: boolean;

  openSettings: (section?: SettingsSectionId) => void;
  selectHome: () => void;
  closeSettings: () => Promise<void>;
  setSettingsSection: (section: SettingsSectionId) => void;
  setSettingsMobilePane: (pane: "nav" | "content") => void;
  setMobilePane: (pane: "list" | "main") => void;
  selectChannel: (id: string) => void;
  selectConversation: (id: string) => void;
  selectDm: (id?: string | null) => void;
  clearSelection: () => void;
  /** Leave any open channel and show the workspace conversation inbox. */
  showInbox: () => void;
  setWorkspaceSearchOpen: (open: boolean) => void;
  setFilterPanelOpen: (open: boolean) => void;
  setRightPanelOpen: (open: boolean) => void;
  setRightPanelView: (view: RightPanelView) => void;
  hydrateConversationsPanel: (machine: MachineSettings) => void;
  setOperationsDeskCollapsed: (collapsed: boolean, persist?: boolean) => Promise<void>;
  toggleOperationsDesk: () => Promise<void>;
  setConversationsPanelCollapsed: (collapsed: boolean, persist?: boolean) => Promise<void>;
  toggleConversationsPanel: () => Promise<void>;
  applySelectionPanelDefault: (selection: ActiveSelection | null) => Promise<void>;
  setCreateChannelOpen: (open: boolean) => void;
  setUserMenuOpen: (open: boolean) => void;
  setDmSearchOpen: (open: boolean) => void;
  setDmCreateGroupOpen: (open: boolean) => void;
  reset: () => void;
}

const initialState = {
  activeView: "home" as AppView,
  settingsSection: "account.myAccount",
  settingsMobilePane: "nav" as "nav" | "content",
  mobilePane: "list" as "list" | "main",
  activeSelection: null as ActiveSelection | null,
  workspaceSearchOpen: false,
  isFilterPanelOpen: false,
  isRightPanelOpen: true,
  rightPanelView: "details" as RightPanelView,
  operationsDeskCollapsed: false,
  conversationsPanelCollapsed: false,
  conversationsPanelPreferenceSet: false,
  createChannelOpen: false,
  userMenuOpen: false,
  dmSearchOpen: false,
  dmCreateGroupOpen: false,
};

function defaultCollapsedForSelection(selection: ActiveSelection | null): boolean {
  return selection?.kind === "channel";
}

export const useUiStore = create<UiState>((set, get) => ({
  ...initialState,

  openSettings(section) {
    set({
      activeView: "settings",
      settingsSection: section ?? "account.myAccount",
      settingsMobilePane: "content",
    });
  },

  selectHome() {
    set({ activeView: "home", activeSelection: null });
  },

  async closeSettings() {
    const { useTabsStore } = await import("./tabs.js");
    const tabs = useTabsStore.getState();
    const active = tabs.tabs.find((tab) => tab.id === tabs.activeId);
    if (active?.view === "settings" && tabs.tabs.length > 1) {
      tabs.closeTab(active.id);
      return;
    }
    const { useChatStore } = await import("./chat.js");
    const hasWorkspace = useChatStore.getState().workspaces.length > 0;
    set({
      activeView: hasWorkspace ? "workspace" : "home",
      settingsMobilePane: "nav",
    });
  },

  setSettingsSection(settingsSection) {
    set({ settingsSection, settingsMobilePane: "content" });
  },

  setSettingsMobilePane(settingsMobilePane) {
    set({ settingsMobilePane });
  },

  setMobilePane(mobilePane) {
    set({ mobilePane });
  },

  selectChannel(id) {
    set({
      activeView: "workspace",
      activeSelection: { kind: "channel", id },
      mobilePane: "main",
    });
    void get().applySelectionPanelDefault({ kind: "channel", id });
  },

  selectConversation(id) {
    set({
      activeView: "workspace",
      activeSelection: { kind: "conversation", id },
      mobilePane: "main",
    });
    void get().applySelectionPanelDefault({ kind: "conversation", id });
  },

  selectDm(id = null) {
    set({
      activeView: "dm",
      activeSelection: { kind: "dm", id },
      mobilePane: id ? "main" : "list",
    });
  },

  clearSelection() {
    set({ activeSelection: null });
  },

  showInbox() {
    const selection = get().activeSelection;
    set({
      activeView: "workspace",
      activeSelection: selection?.kind === "conversation" ? selection : null,
      conversationsPanelCollapsed: false,
    });
  },

  setWorkspaceSearchOpen(workspaceSearchOpen) {
    set({ workspaceSearchOpen });
  },

  setFilterPanelOpen(isFilterPanelOpen) {
    set({ isFilterPanelOpen });
  },

  setRightPanelOpen(isRightPanelOpen) {
    set({ isRightPanelOpen });
  },

  setRightPanelView(rightPanelView) {
    set({ rightPanelView, isRightPanelOpen: true });
  },

  hydrateConversationsPanel(machine) {
    set({
      operationsDeskCollapsed: machine.operationsDeskCollapsed,
      conversationsPanelCollapsed: machine.conversationsPanelCollapsed,
      conversationsPanelPreferenceSet: machine.conversationsPanelPreferenceSet,
    });
  },

  async setOperationsDeskCollapsed(collapsed, persist = true) {
    set({ operationsDeskCollapsed: collapsed });
    if (persist && window.orrbit?.settings) {
      await window.orrbit.settings.set({ operationsDeskCollapsed: collapsed });
    }
  },

  async toggleOperationsDesk() {
    const next = !get().operationsDeskCollapsed;
    await get().setOperationsDeskCollapsed(next, true);
  },

  async setConversationsPanelCollapsed(collapsed, persist = true) {
    set({
      conversationsPanelCollapsed: collapsed,
      conversationsPanelPreferenceSet: persist ? true : get().conversationsPanelPreferenceSet,
    });
    if (persist && window.orrbit?.settings) {
      await window.orrbit.settings.set({
        conversationsPanelCollapsed: collapsed,
        conversationsPanelPreferenceSet: true,
      });
    }
  },

  async toggleConversationsPanel() {
    const next = !get().conversationsPanelCollapsed;
    await get().setConversationsPanelCollapsed(next, true);
  },

  async applySelectionPanelDefault(selection) {
    if (get().conversationsPanelPreferenceSet) return;
    const collapsed = defaultCollapsedForSelection(selection);
    set({ conversationsPanelCollapsed: collapsed });
    if (window.orrbit?.settings) {
      await window.orrbit.settings.set({ conversationsPanelCollapsed: collapsed });
    }
  },

  setCreateChannelOpen(createChannelOpen) {
    set({ createChannelOpen });
  },

  setUserMenuOpen(userMenuOpen) {
    set({ userMenuOpen });
  },

  setDmSearchOpen(dmSearchOpen) {
    set({ dmSearchOpen });
  },

  setDmCreateGroupOpen(dmCreateGroupOpen) {
    set({ dmCreateGroupOpen });
  },

  reset() {
    set({ ...initialState });
  },
}));
