import type {
  AuditEventDTO,
  ChangePasswordInput,
  DataExportJobDTO,
  ExportSectionsInput,
  NotificationPreferencesInput,
  ProfileDTO,
  SettingsCapabilitiesDTO,
  UpdateProfileInput,
  UpdateSessionInput,
  UserSessionDTO,
  WorkspaceMemberDTO,
  WorkspaceRoleDefinitionDTO,
} from "@orrbit/shared";
import { create } from "zustand";
import type { MachineSettings } from "../../../preload/bridge-types.js";
import i18n from "../i18n/index.js";
import { ApiError, api } from "../lib/api.js";
import {
  applyAppearance,
  persistAppearanceLocal,
  withCoalescedAppearance,
} from "../lib/appearance.js";
import {
  normalizePreferenceDocument,
  patchPreferenceDocument,
  type UserPreferenceDocument,
} from "../lib/preferences.js";
import { type SocketState, socketManager } from "../lib/socket.js";
import { isThemeId } from "../lib/themes.js";
import { getUserFacingErrorMessage } from "../lib/user-facing-error.js";
import { voiceSessionManager } from "../lib/voice-session-manager.js";
import { useAuthStore } from "./auth.js";

type SaveState = "idle" | "saving" | "saved" | "error";
type ApiState = "unknown" | "online" | "offline";

interface PreferenceDocument {
  version: number;
  preferences: Record<string, unknown>;
  updatedAt: string | null;
}

interface MediaDevices {
  audioInputs: MediaDeviceInfo[];
  audioOutputs: MediaDeviceInfo[];
  videoInputs: MediaDeviceInfo[];
}

interface SettingsState {
  machine: MachineSettings | null;
  profile: ProfileDTO | null;
  preferences: PreferenceDocument | null;
  preferenceDocument: UserPreferenceDocument;
  notifications: NotificationPreferencesInput | null;
  sessions: UserSessionDTO[];
  capabilities: SettingsCapabilitiesDTO | null;
  activityEvents: AuditEventDTO[];
  activityCursor: string | null;
  exportJobs: DataExportJobDTO[];
  devices: MediaDevices;
  hydrated: boolean;
  loading: boolean;
  saveState: SaveState;
  avatarUploading: boolean;
  avatarError: string | null;
  error: string | null;
  apiState: ApiState;
  socketState: SocketState;
  hydrateMachine: () => Promise<void>;
  hydrateAccount: () => Promise<void>;
  updateMachine: (patch: Partial<MachineSettings>) => Promise<boolean>;
  resetMachine: () => Promise<void>;
  updatePreferences: (patch: Partial<UserPreferenceDocument>) => Promise<boolean>;
  updatePreferenceSection: <K extends keyof UserPreferenceDocument>(
    section: K,
    patch: Partial<UserPreferenceDocument[K]>,
  ) => Promise<boolean>;
  updateNotifications: (patch: Partial<NotificationPreferencesInput>) => Promise<boolean>;
  updateProfile: (patch: UpdateProfileInput) => Promise<boolean>;
  uploadAvatar: (file: File) => Promise<boolean>;
  removeAvatar: () => Promise<boolean>;
  changePassword: (input: ChangePasswordInput) => Promise<boolean>;
  refreshSessions: () => Promise<void>;
  updateSession: (sessionId: string, input: UpdateSessionInput) => Promise<boolean>;
  revokeSession: (sessionId: string) => Promise<boolean>;
  revokeOtherSessions: (keepSessionId?: string) => Promise<boolean>;
  disableAccount: (password: string) => Promise<boolean>;
  deleteAccount: (
    password: string,
    confirmation: string,
    eraseLocalData: boolean,
  ) => Promise<boolean>;
  loadActivity: (reset?: boolean) => Promise<void>;
  refreshExports: () => Promise<void>;
  requestExport: (input: ExportSectionsInput) => Promise<boolean>;
  downloadExport: (exportId: string) => Promise<boolean>;
  enumerateDevices: () => Promise<void>;
  resetAccount: () => void;
}

const emptyDevices: MediaDevices = {
  audioInputs: [],
  audioOutputs: [],
  videoInputs: [],
};

let socketUnsubscribe: (() => void) | null = null;
let connectivityBound = false;
let machineSettingsUnsubscribe: (() => void) | null = null;

function message(error: unknown): string {
  return getUserFacingErrorMessage(error, "settings");
}

function applyMachine(settings: MachineSettings): void {
  const resolved = withCoalescedAppearance(settings);
  applyAppearance(resolved);
  document.documentElement.lang = resolved.language;
  void i18n.changeLanguage(resolved.language);
}

export const useSettingsStore = create<SettingsState>((set, get) => ({
  machine: null,
  profile: null,
  preferences: null,
  preferenceDocument: normalizePreferenceDocument({}),
  notifications: null,
  sessions: [],
  capabilities: null,
  activityEvents: [],
  activityCursor: null,
  exportJobs: [],
  devices: emptyDevices,
  hydrated: false,
  loading: false,
  saveState: "idle",
  avatarUploading: false,
  avatarError: null,
  error: null,
  apiState: navigator.onLine ? "unknown" : "offline",
  socketState: socketManager.connectionState,

  async hydrateMachine() {
    try {
      const loaded = await window.orrbit.settings.get();
      const machine = withCoalescedAppearance(loaded);
      applyMachine(machine);
      set({ machine, hydrated: true });
      if (!machineSettingsUnsubscribe) {
        machineSettingsUnsubscribe = window.orrbit.settings.subscribe((next) => {
          const updated = withCoalescedAppearance(next);
          applyMachine(updated);
          set({ machine: updated });
        });
      }
      // Re-persist extended themes if main still strips them (stale Electron process).
      if (machine.appearance !== loaded.appearance) {
        void window.orrbit.settings.set({ appearance: machine.appearance });
      }
    } catch (error) {
      set({ hydrated: true, error: message(error) });
    }

    if (!connectivityBound) {
      connectivityBound = true;
      window.addEventListener("online", () => set({ apiState: "unknown" }));
      window.addEventListener("offline", () => set({ apiState: "offline" }));
      navigator.mediaDevices?.addEventListener("devicechange", () => {
        void get().enumerateDevices();
      });
    }
    if (!socketUnsubscribe) {
      socketUnsubscribe = socketManager.onConnectionState((socketState) => set({ socketState }));
    }
    await get().enumerateDevices();
  },

  async hydrateAccount() {
    set({ loading: true, error: null });
    try {
      const [profile, preferences, notifications, sessions, capabilities, exportJobs] =
        await Promise.all([
          api.getProfile(),
          api.getPreferences(),
          api.getNotificationPreferences(),
          api.listSessions(),
          api.getSettingsCapabilities(),
          api.listDataExports(),
        ]);
      set({
        profile,
        preferences,
        preferenceDocument: normalizePreferenceDocument(preferences.preferences),
        notifications,
        sessions,
        capabilities,
        exportJobs,
        loading: false,
        apiState: "online",
      });
    } catch (error) {
      set({
        loading: false,
        apiState: navigator.onLine ? "unknown" : "offline",
        error: message(error),
      });
    }
  },

  async updateMachine(patch) {
    const previous = get().machine;
    if (!previous) return false;
    const optimistic = { ...previous, ...patch };
    if (patch.appearance && isThemeId(patch.appearance)) {
      persistAppearanceLocal(patch.appearance);
    }
    applyMachine(optimistic);
    set({ machine: optimistic, saveState: "saving", error: null });
    try {
      const saved = await window.orrbit.settings.set(patch);
      // Stale main may only accept light/dark/system — keep a valid requested theme.
      const machine =
        patch.appearance && isThemeId(patch.appearance) && saved.appearance !== patch.appearance
          ? { ...saved, appearance: patch.appearance }
          : withCoalescedAppearance(saved);
      applyMachine(machine);
      set({ machine, saveState: "saved" });
      await voiceSessionManager.applySettings(machine);
      return true;
    } catch (error) {
      if (previous.appearance) persistAppearanceLocal(previous.appearance);
      applyMachine(previous);
      set({ machine: previous, saveState: "error", error: message(error) });
      return false;
    }
  },

  async resetMachine() {
    persistAppearanceLocal("system");
    const machine = await window.orrbit.settings.reset();
    applyMachine(machine);
    set({ machine, saveState: "saved", error: null });
  },

  async updatePreferences(patch) {
    return get().updatePreferenceSection(
      Object.keys(patch)[0] as keyof UserPreferenceDocument,
      patch[Object.keys(patch)[0] as keyof UserPreferenceDocument] as never,
    );
  },

  async updatePreferenceSection(section, patch) {
    const previous = get().preferences;
    if (!previous) return false;
    const nextDocument = patchPreferenceDocument(previous.preferences, {
      [section]: patch,
    } as Partial<UserPreferenceDocument>);
    const optimistic = {
      ...previous,
      preferences: nextDocument,
    };
    set({
      preferences: optimistic,
      preferenceDocument: normalizePreferenceDocument(nextDocument),
      saveState: "saving",
      error: null,
    });
    try {
      const preferences = await api.updatePreferences({
        version: previous.version,
        preferences: nextDocument,
      });
      set({
        preferences,
        preferenceDocument: normalizePreferenceDocument(preferences.preferences),
        saveState: "saved",
        apiState: "online",
      });
      return true;
    } catch (error) {
      set({
        preferences: previous,
        preferenceDocument: normalizePreferenceDocument(previous.preferences),
        saveState: "error",
        error: message(error),
      });
      return false;
    }
  },

  async updateNotifications(patch) {
    const previous = get().notifications;
    if (!previous) return false;
    const optimistic = { ...previous, ...patch };
    set({ notifications: optimistic, saveState: "saving", error: null });
    try {
      const notifications = await api.updateNotificationPreferences(optimistic);
      set({ notifications, saveState: "saved", apiState: "online" });
      return true;
    } catch (error) {
      set({ notifications: previous, saveState: "error", error: message(error) });
      return false;
    }
  },

  async updateProfile(patch) {
    const previous = get().profile;
    if (!previous) return false;
    set({
      profile: { ...previous, ...patch } as ProfileDTO,
      saveState: "saving",
      error: null,
    });
    try {
      const profile = await api.updateProfile(patch);
      await useAuthStore.getState().updateUser(profile);
      set({ profile, saveState: "saved", apiState: "online" });
      return true;
    } catch (error) {
      set({ profile: previous, saveState: "error", error: message(error) });
      return false;
    }
  },

  async uploadAvatar(file) {
    set({ avatarUploading: true, avatarError: null });
    try {
      const profile = await api.uploadAvatar(file);
      await useAuthStore.getState().updateUser(profile);
      set({ profile, avatarUploading: false, saveState: "saved", apiState: "online" });
      return true;
    } catch (error) {
      set({
        avatarUploading: false,
        avatarError:
          error instanceof ApiError
            ? getUserFacingErrorMessage(error, "settings")
            : i18n.t("settings.avatarErrors.uploadFailed"),
      });
      return false;
    }
  },

  async removeAvatar() {
    set({ avatarUploading: true, avatarError: null });
    try {
      const profile = await api.removeAvatar();
      await useAuthStore.getState().updateUser(profile);
      set({ profile, avatarUploading: false, saveState: "saved", apiState: "online" });
      return true;
    } catch (error) {
      set({
        avatarUploading: false,
        avatarError:
          error instanceof ApiError
            ? getUserFacingErrorMessage(error, "settings")
            : i18n.t("settings.avatarErrors.removeFailed"),
      });
      return false;
    }
  },

  async changePassword(input) {
    set({ saveState: "saving", error: null });
    try {
      await api.changePassword(input);
      set({ saveState: "saved", apiState: "online" });
      return true;
    } catch (error) {
      set({ saveState: "error", error: message(error) });
      return false;
    }
  },

  async refreshSessions() {
    const sessions = await api.listSessions();
    set({ sessions });
  },

  async updateSession(sessionId, input) {
    set({ saveState: "saving", error: null });
    try {
      const session = await api.updateSession(sessionId, input);
      set((state) => ({
        sessions: state.sessions.map((item) => (item.id === sessionId ? session : item)),
        saveState: "saved",
      }));
      return true;
    } catch (error) {
      set({ saveState: "error", error: message(error) });
      return false;
    }
  },

  async revokeSession(sessionId) {
    set({ saveState: "saving", error: null });
    try {
      await api.revokeSession(sessionId);
      set((state) => ({
        sessions: state.sessions.filter((item) => item.id !== sessionId),
        saveState: "saved",
      }));
      return true;
    } catch (error) {
      set({ saveState: "error", error: message(error) });
      return false;
    }
  },

  async revokeOtherSessions(keepSessionId) {
    set({ saveState: "saving", error: null });
    try {
      await api.revokeOtherSessions(keepSessionId);
      await get().refreshSessions();
      set({ saveState: "saved" });
      return true;
    } catch (error) {
      set({ saveState: "error", error: message(error) });
      return false;
    }
  },

  async disableAccount(password) {
    set({ saveState: "saving", error: null });
    try {
      await api.disableAccount(password);
      await useAuthStore.getState().logout();
      return true;
    } catch (error) {
      set({ saveState: "error", error: message(error) });
      return false;
    }
  },

  async deleteAccount(password, confirmation, eraseLocalData) {
    set({ saveState: "saving", error: null });
    try {
      const receipt = await api.deleteAccount({ password, confirmation });
      sessionStorage.setItem("orrbit:last-account-deletion-receipt", JSON.stringify(receipt));
      await useAuthStore.getState().logout({ eraseLocalData });
      return true;
    } catch (error) {
      set({ saveState: "error", error: message(error) });
      return false;
    }
  },

  async loadActivity(reset = false) {
    const cursor = reset ? undefined : (get().activityCursor ?? undefined);
    const page = await api.getAccountActivity({ cursor, limit: 25 });
    set((state) => ({
      activityEvents: reset ? page.events : [...state.activityEvents, ...page.events],
      activityCursor: page.nextCursor,
    }));
  },

  async refreshExports() {
    const exportJobs = await api.listDataExports();
    set({ exportJobs });
  },

  async requestExport(input) {
    set({ saveState: "saving", error: null });
    try {
      const job = await api.requestDataExport(input);
      set((state) => ({
        exportJobs: [job, ...state.exportJobs],
        saveState: "saved",
      }));
      return true;
    } catch (error) {
      set({ saveState: "error", error: message(error) });
      return false;
    }
  },

  async downloadExport(exportId) {
    set({ saveState: "saving", error: null });
    try {
      const payload = await api.downloadDataExport(exportId);
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `orrbit-export-${exportId}.json`;
      anchor.click();
      URL.revokeObjectURL(url);
      set({ saveState: "saved" });
      return true;
    } catch (error) {
      set({ saveState: "error", error: message(error) });
      return false;
    }
  },

  async enumerateDevices() {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      set({
        devices: {
          audioInputs: devices.filter((device) => device.kind === "audioinput"),
          audioOutputs: devices.filter((device) => device.kind === "audiooutput"),
          videoInputs: devices.filter((device) => device.kind === "videoinput"),
        },
      });
    } catch {
      set({ devices: emptyDevices });
    }
  },

  resetAccount() {
    set({
      profile: null,
      preferences: null,
      preferenceDocument: normalizePreferenceDocument({}),
      notifications: null,
      sessions: [],
      capabilities: null,
      activityEvents: [],
      activityCursor: null,
      exportJobs: [],
      saveState: "idle",
      error: null,
      apiState: navigator.onLine ? "unknown" : "offline",
    });
  },
}));

export type { WorkspaceMemberDTO, WorkspaceRoleDefinitionDTO };
