import { create } from "zustand";

export type WorkspaceSettingsSection =
  | "overview"
  | "features"
  | "gifs"
  | "integrations"
  | "members"
  | "invitations"
  | "roles"
  | "channels"
  | "audit"
  | "danger";

interface WorkspaceSettingsState {
  open: boolean;
  section: WorkspaceSettingsSection;
  openWorkspaceSettings: (section?: WorkspaceSettingsSection) => void;
  closeWorkspaceSettings: () => void;
  setWorkspaceSettingsSection: (section: WorkspaceSettingsSection) => void;
}

export const useWorkspaceSettingsStore = create<WorkspaceSettingsState>((set) => ({
  open: false,
  section: "overview",
  openWorkspaceSettings(section = "overview") {
    set({ open: true, section });
  },
  closeWorkspaceSettings() {
    set({ open: false });
  },
  setWorkspaceSettingsSection(section) {
    set({ section });
  },
}));
