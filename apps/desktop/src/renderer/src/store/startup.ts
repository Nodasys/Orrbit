import { create } from "zustand";
import type { InstanceBootstrapDTO } from "@orrbit/shared";
import type {
  AuthDeepLinkPayload,
  InstanceConnectionSettings,
  SavedInstanceConnection,
  StartupDiagnosticStage,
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
import {
  StartupTimeoutError,
  startupErrorCategory,
  withStartupTimeout,
  type StartupStage,
} from "../lib/startup-control.js";

interface DiscoveredInstance {
  baseUrl: string;
  apiBaseUrl: string;
  bootstrap: InstanceBootstrapDTO;
  label: string;
  isLocal: boolean;
}

interface StartupState {
  phase: StartupPhase;
  stage: StartupStage;
  failedStage: StartupDiagnosticStage | null;
  errorCode: string | null;
  stageStartedAt: number;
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
const STARTUP_DEADLINE_MS = 45_000;
const IPC_TIMEOUT_MS = 5_000;
let initializationInFlight: Promise<void> | null = null;
let detectionInFlight: Promise<void> | null = null;
let startupGeneration = 0;

function logStartup(
  stage: StartupDiagnosticStage,
  outcome: "started" | "succeeded" | "failed" | "timed_out",
  durationMs: number,
  errorCategory?: string,
): void {
  void window.orrbit.diagnostics
    .logStartup({ process: "renderer", stage, outcome, durationMs, errorCategory })
    .catch(() => undefined);
}

function transitionStartup(stage: StartupDiagnosticStage): void {
  const previous = useStartupStore.getState();
  if (previous.stage !== "failed" && previous.stage !== stage) {
    logStartup(previous.stage, "succeeded", Date.now() - previous.stageStartedAt);
  }
  useStartupStore.setState({
    stage,
    stageStartedAt: Date.now(),
    failedStage: null,
    errorCode: null,
  });
  logStartup(stage, "started", 0);
}

function finishStartup(): void {
  const previous = useStartupStore.getState();
  if (previous.stage !== "failed" && previous.stage !== "ready") {
    logStartup(previous.stage, "succeeded", Date.now() - previous.stageStartedAt);
  }
  useStartupStore.setState({ stage: "ready", stageStartedAt: Date.now() });
  logStartup("ready", "succeeded", 0);
}

function failStartup(error: unknown, fallbackMessage: string): void {
  const state = useStartupStore.getState();
  const failedStage = state.stage === "failed" ? state.failedStage : state.stage;
  const errorCode = startupErrorCategory(error);
  if (failedStage) {
    logStartup(
      failedStage,
      error instanceof StartupTimeoutError ? "timed_out" : "failed",
      Date.now() - state.stageStartedAt,
      errorCode,
    );
  }
  useStartupStore.setState({
    phase: "error",
    route: "error",
    stage: "failed",
    failedStage,
    errorCode,
    errorMessage:
      error instanceof StartupTimeoutError
        ? "Orrbit took too long to finish starting. Your data is safe."
        : fallbackMessage,
    probing: false,
  });
}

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
  stage: "renderer_startup",
  failedStage: null,
  errorCode: null,
  stageStartedAt: Date.now(),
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
    const generation = ++startupGeneration;
    initializationInFlight = (async () => {
      set({
        phase: "initializing",
        route: "loading",
        errorMessage: null,
        errorCode: null,
        failedStage: null,
        explicitRoute: null,
        userRequestedConnect: false,
      });
      try {
        transitionStartup("loading_configuration");
        let settings = await withStartupTimeout(
          window.orrbit.instance.getConnection(),
          IPC_TIMEOUT_MS,
          "loading_configuration",
        );
        if (generation !== startupGeneration) return;
        settings = await withStartupTimeout(
          migrateDefaultConnectionIfNeeded(settings),
          IPC_TIMEOUT_MS,
          "loading_configuration",
        );
        if (generation !== startupGeneration) return;
        const active = activeConnectionFrom(settings);
        set({ connectionSettings: settings, activeConnection: active });

        if (!active) {
          set({ phase: "not_connected", route: "welcome", bootstrap: null });
          finishStartup();
          return;
        }

        setRuntimeEndpoints(active.baseUrl);
        api.setTokens(null);
        await get().retryDetection();
      } catch (error) {
        if (generation === startupGeneration) failStartup(error, "Orrbit could not start.");
      }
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
    if (detectionInFlight) return detectionInFlight;
    const generation = ++startupGeneration;
    detectionInFlight = (async () => {
      const active = get().activeConnection;
      if (!active) {
        set({ phase: "not_connected", route: "welcome", bootstrap: null });
        finishStartup();
        return;
      }

      set({ phase: "detecting_instance", route: "loading", errorMessage: null });
      transitionStartup("connecting_to_instance");
      setRuntimeEndpoints(active.baseUrl);

      const attempts = active.isLocal ? LOCAL_WAIT_ATTEMPTS : 1;
      const deadline = Date.now() + STARTUP_DEADLINE_MS;
      let lastFailure: Extract<InstanceProbeResult, { ok: false }> | null = null;

      for (let attempt = 0; attempt < attempts; attempt += 1) {
        if (generation !== startupGeneration) return;
        if (active.isLocal && attempt > 0) {
          set({ phase: "waiting_for_instance", route: "waiting" });
          await new Promise((resolve) =>
            window.setTimeout(resolve, Math.min(LOCAL_WAIT_INTERVAL_MS, deadline - Date.now())),
          );
        }

        const remaining = deadline - Date.now();
        if (remaining <= 0) {
          throw new StartupTimeoutError("connecting_to_instance", STARTUP_DEADLINE_MS);
        }
        const probe = await probeInstance(active.apiBaseUrl, Math.min(8_000, remaining));
        if (generation !== startupGeneration) return;
        if (probe.ok) {
          transitionStartup("checking_compatibility");
          const updated: SavedInstanceConnection = {
            ...active,
            instanceName: probe.bootstrap.instanceName,
            lastConnectedAt: new Date().toISOString(),
          };
          const settings = await withStartupTimeout(
            window.orrbit.instance.add(updated),
            IPC_TIMEOUT_MS,
            "checking_compatibility",
          );
          if (generation !== startupGeneration) return;
          set({
            connectionSettings: settings,
            activeConnection: activeConnectionFrom(settings),
            bootstrap: probe.bootstrap,
          });

          transitionStartup("restoring_session");
          const authResult = await useAuthStore
            .getState()
            .tryRestoreSession(() => transitionStartup("loading_account"));
          if (generation !== startupGeneration) return;
          const phase: StartupPhase = !probe.bootstrap.configured
            ? "instance_not_configured"
            : authResult === "unauthenticated"
              ? "unauthenticated"
              : "authenticated";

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
                    authStatus:
                      authResult === "unauthenticated" ? "unauthenticated" : "authenticated",
                    userRequestedConnect: get().userRequestedConnect,
                  }),
            explicitRoute: null,
            errorMessage: null,
          });
          finishStartup();
          return;
        }

        lastFailure = probe;
        if (attempt === 0 && ["timeout", "network", "server_error"].includes(probe.code)) {
          transitionStartup("restoring_session");
          const restored = await useAuthStore
            .getState()
            .tryRestoreSession(() => transitionStartup("loading_account"));
          if (generation !== startupGeneration) return;
          if (restored === "authenticated" || restored === "unreachable") {
            set({
              phase: "authenticated",
              route: "app",
              errorMessage: null,
              explicitRoute: null,
            });
            finishStartup();
            return;
          }
          transitionStartup("connecting_to_instance");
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
      if (phase === "unreachable") {
        const category =
          lastFailure?.code === "timeout" ? "STARTUP_NETWORK_TIMEOUT" : "STARTUP_NETWORK_ERROR";
        logStartup(
          "connecting_to_instance",
          lastFailure?.code === "timeout" ? "timed_out" : "failed",
          Date.now() - get().stageStartedAt,
          category,
        );
        set({ stage: "failed", failedStage: "connecting_to_instance", errorCode: category });
      }
    })();
    try {
      // biome-ignore lint/nursery/noFloatingPromises: this shared probe promise is awaited exactly once here.
      await detectionInFlight;
    } catch (error) {
      if (generation === startupGeneration)
        failStartup(error, "Orrbit could not reach this instance.");
    } finally {
      if (generation === startupGeneration) set({ probing: false });
      detectionInFlight = null;
    }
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
    const candidates = localDiscoveryCandidates(
      config.backend === "remote" ? "" : config.defaultApiUrl,
    );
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
