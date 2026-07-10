import { create } from "zustand";

export type ActiveSelection =
  | { kind: "channel"; id: string }
  | { kind: "conversation"; id: string };

export type RightPanelView = "details" | "participants" | "activity";
export type AppView = "workspace" | "settings";
export type SettingsSectionId = string;

interface UiState {
  activeView: AppView;
  settingsSection: SettingsSectionId;
  settingsMobilePane: "nav" | "content";
  activeSelection: ActiveSelection | null;
  isListOpen: boolean;
  isFilterPanelOpen: boolean;
  isRightPanelOpen: boolean;
  rightPanelView: RightPanelView;

  openSettings: (section?: SettingsSectionId) => void;
  closeSettings: () => void;
  setSettingsSection: (section: SettingsSectionId) => void;
  setSettingsMobilePane: (pane: "nav" | "content") => void;
  selectChannel: (id: string) => void;
  selectConversation: (id: string) => void;
  clearSelection: () => void;
  setListOpen: (open: boolean) => void;
  setFilterPanelOpen: (open: boolean) => void;
  setRightPanelOpen: (open: boolean) => void;
  setRightPanelView: (view: RightPanelView) => void;
  reset: () => void;
}

const initialState = {
  activeView: "workspace" as AppView,
  settingsSection: "account.myAccount",
  settingsMobilePane: "nav" as "nav" | "content",
  activeSelection: null as ActiveSelection | null,
  isListOpen: true,
  isFilterPanelOpen: false,
  isRightPanelOpen: false,
  rightPanelView: "details" as RightPanelView,
};

export const useUiStore = create<UiState>((set) => ({
  ...initialState,

  openSettings(section) {
    set({
      activeView: "settings",
      settingsSection: section ?? "account.myAccount",
      settingsMobilePane: "content",
    });
  },

  closeSettings() {
    set({ activeView: "workspace", settingsMobilePane: "nav" });
  },

  setSettingsSection(settingsSection) {
    set({ settingsSection, settingsMobilePane: "content" });
  },

  setSettingsMobilePane(settingsMobilePane) {
    set({ settingsMobilePane });
  },

  selectChannel(id) {
    set({ activeSelection: { kind: "channel", id } });
  },

  selectConversation(id) {
    set({ activeSelection: { kind: "conversation", id } });
  },

  clearSelection() {
    set({ activeSelection: null });
  },

  setListOpen(isListOpen) {
    set({ isListOpen });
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

  reset() {
    set({ ...initialState });
  },
}));
