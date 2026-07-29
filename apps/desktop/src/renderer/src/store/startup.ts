import { create } from "zustand";
import type { InstanceBootstrapDTO } from "@orrbit/shared";
import type {
  AuthDeepLinkPayload,
  InstanceConnectionSettings,
  SavedInstanceConnection,
} from "../../../preload/bridge-types.js";
import { config, setRuntimeEndpoints } from "../lib/config.js";
import {
  localDiscoveryCandidates,
  normalizeInstanceAddress,
  probeInstance,
  type InstanceProbeResult,
} from "../lib/instance-probe.js";
import {
  canOpenLoginRoute,
  canOpenSetupRoute,
  resolveDeepLinkRoute,
  resolveStartupRoute,
  type StartupPhase,
  type StartupRoute,
} from "../lib/startup-routing.js";
import { api } from "../lib/api.js";
import { useAuthStore } from "./auth.js";

interface DiscoveredInstance {
  baseUrl: string;
  apiBaseUrl: string;
  bootstrap: InstanceBootstrapDTO;
  label: string;
  isLocal: boolean;
}

interface StartupState {
  phase: StartupPhase;
  route: StartupRoute;
  bootstrap: InstanceBootstrapDTO | null;
  connectionSettings: InstanceConnectionSettings | null;
  activeConnection: SavedInstanceConnection | null;
  errorMessage: string | null;
  userRequestedConnect: boolean;
  explicitRoute: StartupRoute | null;
  pendingDeepLink: AuthDeepLinkPayload | null;
  discoveredInstances: DiscoveredInstance[];
  probing: boolean;
  initialize: () => Promise<void>;
  retryDetection: () => Promise<void>;
  openConnect: () => void;
  openWelcome: () => void;
  openLogin: () => void;
  openRegister: () => void;
  openRecovery: () => void;
  openSetup: () => void;
  handleDeepLink: (payload: AuthDeepLinkPayload) => void;
  clearDeepLink: () => void;
  connectToAddress: (address: string) => Promise<boolean>;
  selectDiscoveredInstance: (apiBaseUrl: string) => Promise<boolean>;
  discoverLocalInstances: () => Promise<void>;
  useAnotherInstance: () => Promise<void>;
  completeSetup: () => Promise<void>;
  guardRoute: (requested: StartupRoute) => StartupRoute;
}

const LOCAL_WAIT_ATTEMPTS = 12;
const LOCAL_WAIT_INTERVAL_MS = 2_500;
let initializationInFlight: Promise<void> | null = null;

function activeConnectionFrom(
  settings: InstanceConnectionSettings | null,
): SavedInstanceConnection | null {
  if (!settings?.activeInstanceId) return null;
  return settings.instances.find((item) => item.id === settings.activeInstanceId) ?? null;
}

async function migrateDefaultConnectionIfNeeded(
  settings: InstanceConnectionSettings,
): Promise<InstanceConnectionSettings> {
  if (settings.instances.length > 0) return settings;
  const parsed = normalizeInstanceAddress(config.defaultApiUrl);
  if (!parsed) return settings;
  const migrated: SavedInstanceConnection = {
    id: config.defaultApiUrl,
    baseUrl: parsed.baseUrl,
    apiBaseUrl: parsed.apiBaseUrl,
    instanceName: null,
    isLocal: config.backend === "local",
    lastConnectedAt: null,
  };
  const next = {
    activeInstanceId: migrated.id,
    instances: [migrated],
  };
  await window.orrbit.instance.setConnection(next);
  return next;
}

function mapProbeFailure(result: Extract<InstanceProbeResult, { ok: false }>): StartupPhase {
  switch (result.code) {
    case "incompatible":
      return "incompatible";
    case "not_orrbit":
      return "invalid_instance";
    case "timeout":
    case "network":
    case "server_error":
      return "unreachable";
    default:
      return "error";
  }
}

export const useStartupStore = create<StartupState>((set, get) => ({
  phase: "initializing",
  route: "loading",
  bootstrap: null,
  connectionSettings: null,
  activeConnection: null,
  errorMessage: null,
  userRequestedConnect: false,
  explicitRoute: null,
  pendingDeepLink: null,
  discoveredInstances: [],
  probing: false,

  async initialize() {
    if (initializationInFlight) return initializationInFlight;
    initializationInFlight = (async () => {
      set({
        phase: "initializing",
        route: "loading",
        errorMessage: null,
        explicitRoute: null,
        userRequestedConnect: false,
      });

      let settings = await window.orrbit.instance.getConnection();
      settings = await migrateDefaultConnectionIfNeeded(settings);
      const active = activeConnectionFrom(settings);
      set({ connectionSettings: settings, activeConnection: active });

      if (!active) {
        set({
          phase: "not_connected",
          route: "welcome",
          bootstrap: null,
        });
        return;
      }

      setRuntimeEndpoints(active.baseUrl);
      api.setTokens(null);
      await get().retryDetection();
    })();
    try {
      const initialization = initializationInFlight;
      // biome-ignore lint/nursery/noFloatingPromises: Biome 2.5.6 misclassifies this awaited nullable promise.
      if (initialization) await initialization;
    } finally {
      initializationInFlight = null;
    }
  },

  async retryDetection() {
    const active = get().activeConnection;
    if (!active) {
      set({ phase: "not_connected", route: "welcome", bootstrap: null });
      return;
    }

    set({ phase: "detecting_instance", route: "loading", errorMessage: null });
    setRuntimeEndpoints(active.baseUrl);

    const attempts = active.isLocal ? LOCAL_WAIT_ATTEMPTS : 1;
    let lastFailure: Extract<InstanceProbeResult, { ok: false }> | null = null;

    for (let attempt = 0; attempt < attempts; attempt += 1) {
      if (active.isLocal && attempt > 0) {
        set({ phase: "waiting_for_instance", route: "waiting" });
        await new Promise((resolve) => window.setTimeout(resolve, LOCAL_WAIT_INTERVAL_MS));
      }

      const probe = await probeInstance(active.apiBaseUrl);
      if (probe.ok) {
        const updated: SavedInstanceConnection = {
          ...active,
          instanceName: probe.bootstrap.instanceName,
          lastConnectedAt: new Date().toISOString(),
        };
        const settings = await window.orrbit.instance.add(updated);
        set({
          connectionSettings: settings,
          activeConnection: activeConnectionFrom(settings),
          bootstrap: probe.bootstrap,
        });

        const authResult = await useAuthStore.getState().tryRestoreSession();
        const phase: StartupPhase = !probe.bootstrap.configured
          ? "instance_not_configured"
          : authResult === "authenticated"
            ? "authenticated"
            : authResult === "unreachable"
              ? "unreachable"
              : "unauthenticated";

        set({
          phase,
          route:
            get().pendingDeepLink && probe.bootstrap.configured
              ? resolveDeepLinkRoute({
                  action: get().pendingDeepLink!.action,
                  hasActiveConnection: true,
                  bootstrap: probe.bootstrap,
                  currentRoute: get().route,
                })
              : get().guardRoute(
                  resolveStartupRoute({
                    phase,
                    hasActiveConnection: true,
                    bootstrap: probe.bootstrap,
                    authStatus:
                      authResult === "authenticated"
                        ? "authenticated"
                        : authResult === "unreachable"
                          ? "loading"
                          : "unauthenticated",
                    userRequestedConnect: get().userRequestedConnect,
                  }),
                ),
          explicitRoute: null,
          errorMessage: null,
        });
        return;
      }

      lastFailure = probe;
      if (attempt === 0 && ["timeout", "network", "server_error"].includes(probe.code)) {
        const restored = await useAuthStore.getState().tryRestoreSession();
        if (restored === "authenticated") {
          set({
            phase: "authenticated",
            route: "app",
            errorMessage: null,
            explicitRoute: null,
          });
          return;
        }
      }
      if (!active.isLocal) break;
    }

    const phase = lastFailure ? mapProbeFailure(lastFailure) : "unreachable";
    set({
      phase,
      bootstrap: null,
      route: phase === "unreachable" ? "unreachable" : "error",
      errorMessage: lastFailure?.message ?? "Orrbit could not reach this instance.",
      explicitRoute: null,
    });
  },

  openConnect() {
    set({ userRequestedConnect: true, explicitRoute: "connect", route: "connect" });
  },

  openWelcome() {
    set({ userRequestedConnect: false, explicitRoute: "welcome", route: "welcome" });
  },

  openLogin() {
    const route = get().guardRoute("login");
    set({ explicitRoute: route, route });
  },

  openRegister() {
    const policy = get().bootstrap?.registrationPolicy;
    const hasInvitation = get().pendingDeepLink?.action === "invitation";
    const route: StartupRoute =
      policy === "open" || policy === "approval_required" || hasInvitation ? "register" : "login";
    set({ explicitRoute: route, route });
  },

  openRecovery() {
    const route: StartupRoute = get().bootstrap?.passwordRecoveryAvailable ? "recovery" : "login";
    set({ explicitRoute: route, route });
  },

  openSetup() {
    const route = get().guardRoute("setup");
    set({ explicitRoute: route, route });
  },

  handleDeepLink(payload) {
    const { activeConnection, bootstrap, route: currentRoute } = get();
    const route = resolveDeepLinkRoute({
      action: payload.action,
      hasActiveConnection: Boolean(activeConnection),
      bootstrap,
      currentRoute,
    });
    set({
      pendingDeepLink: payload,
      explicitRoute: bootstrap?.configured || !activeConnection ? route : null,
      route,
    });
  },

  clearDeepLink() {
    set({ pendingDeepLink: null });
  },

  async connectToAddress(address: string) {
    const parsed = normalizeInstanceAddress(address);
    if (!parsed) {
      set({
        phase: "invalid_instance",
        route: "error",
        errorMessage: "This address does not appear to be an Orrbit instance.",
      });
      return false;
    }

    set({ probing: true, errorMessage: null });
    const probe = await probeInstance(parsed.apiBaseUrl);
    set({ probing: false });

    if (!probe.ok) {
      set({
        phase: mapProbeFailure(probe),
        route:
          probe.code === "incompatible" || probe.code === "not_orrbit" ? "error" : "unreachable",
        errorMessage: probe.message,
      });
      return false;
    }

    const saved: SavedInstanceConnection = {
      id: probe.bootstrap.instanceId,
      baseUrl: parsed.baseUrl,
      apiBaseUrl: parsed.apiBaseUrl,
      instanceName: probe.bootstrap.instanceName,
      isLocal: parsed.baseUrl.includes("localhost") || parsed.baseUrl.includes("127.0.0.1"),
      lastConnectedAt: new Date().toISOString(),
    };

    await window.orrbit.session.clear();
    api.setTokens(null);
    useAuthStore.setState({
      status: "unauthenticated",
      user: null,
      sessionId: null,
      error: null,
    });

    const settings = await window.orrbit.instance.add(saved);
    const active = activeConnectionFrom(settings);
    set({
      connectionSettings: settings,
      activeConnection: active,
      bootstrap: probe.bootstrap,
      userRequestedConnect: false,
      explicitRoute: null,
    });

    setRuntimeEndpoints(saved.baseUrl);

    const phase: StartupPhase = probe.bootstrap.configured
      ? "unauthenticated"
      : "instance_not_configured";
    set({
      phase,
      route:
        get().pendingDeepLink && probe.bootstrap.configured
          ? resolveDeepLinkRoute({
              action: get().pendingDeepLink!.action,
              hasActiveConnection: true,
              bootstrap: probe.bootstrap,
              currentRoute: get().route,
            })
          : resolveStartupRoute({
              phase,
              hasActiveConnection: true,
              bootstrap: probe.bootstrap,
              authStatus: "unauthenticated",
              userRequestedConnect: false,
            }),
    });
    return true;
  },

  async selectDiscoveredInstance(apiBaseUrl: string) {
    const match = get().discoveredInstances.find((item) => item.apiBaseUrl === apiBaseUrl);
    if (!match) return false;
    return get().connectToAddress(match.baseUrl);
  },

  async discoverLocalInstances() {
    set({ probing: true, errorMessage: null });
    const candidates = localDiscoveryCandidates(config.defaultApiUrl);
    const discovered: DiscoveredInstance[] = [];
    const seenInstanceIds = new Set<string>();

    for (const candidate of candidates) {
      const probe = await probeInstance(candidate.apiBaseUrl, 4_000);
      if (!probe.ok) continue;
      if (seenInstanceIds.has(probe.bootstrap.instanceId)) continue;
      seenInstanceIds.add(probe.bootstrap.instanceId);

      discovered.push({
        baseUrl: candidate.baseUrl,
        apiBaseUrl: candidate.apiBaseUrl,
        bootstrap: probe.bootstrap,
        label: probe.bootstrap.instanceName ?? candidate.baseUrl,
        isLocal: true,
      });
    }

    set({ discoveredInstances: discovered, probing: false });
  },

  async useAnotherInstance() {
    await window.orrbit.session.clear();
    api.setTokens(null);
    useAuthStore.setState({
      status: "unauthenticated",
      user: null,
      sessionId: null,
      error: null,
    });
    const settings = await window.orrbit.instance.setActive(null);
    set({
      phase: "not_connected",
      bootstrap: null,
      activeConnection: null,
      connectionSettings: settings,
      explicitRoute: "connect",
      route: "connect",
      userRequestedConnect: true,
      errorMessage: null,
    });
  },

  async completeSetup() {
    await get().retryDetection();
  },

  guardRoute(requested: StartupRoute): StartupRoute {
    const { phase, bootstrap, activeConnection, explicitRoute } = get();
    if (explicitRoute && requested === explicitRoute) return explicitRoute;

    if (requested === "setup") {
      return canOpenSetupRoute({
        bootstrap,
        hasActiveConnection: Boolean(activeConnection),
        phase,
      })
        ? "setup"
        : canOpenLoginRoute({ bootstrap, hasActiveConnection: Boolean(activeConnection), phase })
          ? "login"
          : activeConnection
            ? phase === "unreachable"
              ? "unreachable"
              : "unconfigured"
            : "connect";
    }

    if (requested === "login") {
      return canOpenLoginRoute({
        bootstrap,
        hasActiveConnection: Boolean(activeConnection),
        phase,
      })
        ? "login"
        : canOpenSetupRoute({ bootstrap, hasActiveConnection: Boolean(activeConnection), phase })
          ? "unconfigured"
          : activeConnection
            ? phase === "unreachable"
              ? "unreachable"
              : "welcome"
            : "connect";
    }

    return resolveStartupRoute({
      phase,
      hasActiveConnection: Boolean(activeConnection),
      bootstrap,
      authStatus: useAuthStore.getState().status,
      userRequestedConnect: get().userRequestedConnect,
    });
  },
}));
