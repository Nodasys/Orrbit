import type {
  InstallationCompleteDTO,
  InstallationProgressDTO,
  InstallationReviewDTO,
  InstallationStatusDTO,
  InstallationWizardStep,
  NetworkOptionsDTO,
  StorageOptionDTO,
} from "@orrbit/shared";
import { create } from "zustand";
import { api } from "../lib/api.js";
import { useAuthStore } from "./auth.js";

interface SetupState {
  loading: boolean;
  status: InstallationStatusDTO | null;
  progress: InstallationProgressDTO | null;
  review: InstallationReviewDTO | null;
  summary: InstallationCompleteDTO | null;
  storageOptions: StorageOptionDTO[];
  networkOptions: NetworkOptionsDTO | null;
  error: string | null;
  installationSessionToken: string | null;
  hydrate: () => Promise<void>;
  start: () => Promise<void>;
  saveLanguage: (language: string) => Promise<void>;
  goBack: () => Promise<void>;
  createAdministrator: (input: {
    username: string;
    displayName: string;
    email: string;
    password: string;
    passwordConfirm: string;
  }) => Promise<void>;
  saveInstance: (input: {
    instanceName: string;
    description?: string;
    organizationName?: string;
    timeZone: string;
    dateFormat: "MDY" | "DMY" | "YMD";
    timeFormat: "12h" | "24h";
  }) => Promise<void>;
  loadStorageOptions: () => Promise<void>;
  saveStorage: (mode: string, customPath?: string) => Promise<void>;
  loadNetworkOptions: () => Promise<void>;
  saveNetwork: (input: {
    localNetworkAccess: boolean;
    hostname?: string;
    port?: number;
  }) => Promise<void>;
  saveStartup: (input: {
    startAutomatically: boolean;
    openAutomatically: boolean;
    launchFullscreen: boolean;
    keepRunning: boolean;
  }) => Promise<void>;
  saveBackup: (input: {
    automaticBackups: boolean;
    frequency: "daily" | "weekly" | "manual";
    backupTime: string;
    location: "orrbit_storage" | "external" | "custom";
    retentionCount: number;
    runTestBackup?: boolean;
  }) => Promise<void>;
  loadReview: () => Promise<void>;
  apply: () => Promise<void>;
  pollProgress: () => Promise<void>;
  loadSummary: () => Promise<void>;
  setStepFromStatus: () => InstallationWizardStep;
}

export const useSetupStore = create<SetupState>((set, get) => ({
  loading: true,
  status: null,
  progress: null,
  review: null,
  summary: null,
  storageOptions: [],
  networkOptions: null,
  error: null,
  installationSessionToken: null,

  async hydrate() {
    set({ loading: true, error: null });
    try {
      const status = await api.getInstallationStatus();
      set({ status, loading: false });
      if (status.state === "installation_validation" || status.state === "failed") {
        await get().pollProgress();
      }
    } catch (err) {
      set({
        loading: false,
        error: err instanceof Error ? err.message : "Could not load installation status",
      });
    }
  },

  async start() {
    const status = await api.startInstallation();
    set({ status, error: null });
  },

  async saveLanguage(language) {
    const status = await api.saveInstallationLanguage(language);
    set({ status, error: null });
  },

  async goBack() {
    const status = await api.goBackInstallation(get().installationSessionToken);
    set({ status, error: null, review: null });
  },

  async createAdministrator(input) {
    const result = await window.orrbit.session.installAdministrator(input);
    await useAuthStore.getState().establishSession(result.session);
    set({
      installationSessionToken: result.installationSessionToken,
      error: null,
    });
    const status = await api.getInstallationStatus();
    set({ status });
  },

  async saveInstance(input) {
    const status = await api.saveInstallationInstance(input, get().installationSessionToken);
    set({ status, error: null });
  },

  async loadStorageOptions() {
    const options = await api.getInstallationStorageOptions(get().installationSessionToken);
    set({ storageOptions: options });
  },

  async saveStorage(mode, customPath) {
    const status = await api.saveInstallationStorage(
      { mode, customPath },
      get().installationSessionToken,
    );
    set({ status, error: null });
  },

  async loadNetworkOptions() {
    const options = await api.getInstallationNetworkOptions(get().installationSessionToken);
    set({ networkOptions: options });
  },

  async saveNetwork(input) {
    const status = await api.saveInstallationNetwork(input, get().installationSessionToken);
    set({ status, error: null });
  },

  async saveStartup(input) {
    const status = await api.saveInstallationStartup(input, get().installationSessionToken);
    set({ status, error: null });
  },

  async saveBackup(input) {
    const status = await api.saveInstallationBackup(input, get().installationSessionToken);
    set({ status, error: null });
  },

  async loadReview() {
    try {
      const review = await api.getInstallationReview(get().installationSessionToken);
      set({ review, error: null });
    } catch {
      set({ review: null });
      await get().hydrate();
    }
  },

  async apply() {
    const progress = await api.applyInstallation(get().installationSessionToken);
    const status = await api.getInstallationStatus();
    set({ progress, status, error: null });
  },

  async pollProgress() {
    const progress = await api.getInstallationProgress();
    const status = await api.getInstallationStatus();
    set({ progress, status });
  },

  async loadSummary() {
    const summary = await api.getInstallationCompleteSummary();
    set({ summary });
  },

  setStepFromStatus() {
    return get().status?.currentStep ?? "welcome";
  },
}));
