import type { InstanceBootstrapDTO } from "@orrbit/shared";
import { create } from "zustand";
import type {
  AuthDeepLinkPayload,
  InstanceConnectionSettings,
  SavedInstanceConnection,
  StartupDiagnosticStage,
} from "../../../preload/bridge-types.js";
import { api } from "../lib/api.js";
import { config, setRuntimeEndpoints } from "../lib/config.js";
import {
  type InstanceProbeResult,
  isLocalInstanceAddress,
  isLoopbackInstanceAddress,
  localDiscoveryCandidates,
  normalizeInstanceAddress,
  probeInstance,
} from "../lib/instance-probe.js";
import {
  type StartupStage,
  StartupTimeoutError,
  startupErrorCategory,
} from "../lib/startup-control.js";
import {
  type StartupAttempt,
  StartupCancelledError,
  StartupCoordinator,
  type StartupOperationEvent,
} from "../lib/startup-coordinator.js";
import {
  canOpenLoginRoute,
  canOpenSetupRoute,
  resolveDeepLinkRoute,
  resolveStartupRoute,
  type StartupPhase,
  type StartupRoute,
} from "../lib/startup-routing.js";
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
const REMOTE_ATTEMPTS = 3;
const PROBE_TIMEOUT_MS = 7_000;
const STARTUP_DEADLINE_MS = 45_000;
const IPC_TIMEOUT_MS = 5_000;
const startupCoordinator = new StartupCoordinator((event: StartupOperationEvent) => {
  void window.orrbit.diagnostics
    .logStartup({ process: "renderer", ...event })
    .catch(() => undefined);
});

function transitionStartup(stage: StartupDiagnosticStage): void {
  useStartupStore.setState({
    stage,
    stageStartedAt: Date.now(),
    failedStage: null,
    errorCode: null,
  });
}

function finishStartup(attempt: StartupAttempt): void {
  if (!attempt.isActive()) return;
  useStartupStore.setState({ stage: "ready", stageStartedAt: Date.now() });
  void window.orrbit.diagnostics.logStartup({
    process: "renderer",
    stage: "ready",
    outcome: "succeeded",
    durationMs: 0,
    attemptId: attempt.id,
  });
}

function failStartup(attempt: StartupAttempt, error: unknown, fallbackMessage: string): void {
  if (!attempt.isActive() || error instanceof StartupCancelledError) return;
  const state = useStartupStore.getState();
  const failedStage = state.stage === "failed" ? state.failedStage : state.stage;
  const errorCode = startupErrorCategory(error);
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

function hostnameOf(address: string): string | undefined {
  try {
    return new URL(address).hostname;
  } catch {
    return undefined;
  }
}

function abortableDelay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(resolve, ms);
    signal.addEventListener(
      "abort",
      () => {
        window.clearTimeout(timer);
        reject(new StartupCancelledError(String(signal.reason ?? "cancelled")));
      },
      { once: true },
    );
  });
}

class InstanceProbeFailure extends Error {
  constructor(readonly result: Extract<InstanceProbeResult, { ok: false }>) {
    super(result.message);
    this.name = "InstanceProbeFailure";
  }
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
  // A production build must never adopt a loopback default silently — a
  // misbuilt bundle falls through to the connect screen instead.
  if (import.meta.env.PROD && isLoopbackInstanceAddress(parsed.baseUrl)) return settings;
  const migrated: SavedInstanceConnection = {
    id: config.defaultApiUrl,
    baseUrl: parsed.baseUrl,
    apiBaseUrl: parsed.apiBaseUrl,
    instanceName: null,
    isLocal: isLocalInstanceAddress(parsed.baseUrl),
    origin: "default",
    lastConnectedAt: null,
  };
  const next: InstanceConnectionSettings = {
    schemaVersion: 2,
    activeInstanceId: migrated.id,
    instances: [migrated],
  };
  return window.orrbit.instance.setConnection(next);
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

export const useStartupStore = create<StartupState>((set, get) => {
  async function restoreAuthentication(
    attempt: StartupAttempt,
    destinationHostname?: string,
  ): Promise<"authenticated" | "unauthenticated" | "unreachable"> {
    transitionStartup("restoring_session");
    const restored = await attempt.operation(
      {
        callSite: "startup.restoreSessionVault",
        stage: "restoring_session",
        transport: "ipc",
        destinationHostname,
        endpointCategory: "secure_session_restore_and_refresh",
        timeoutMs: 25_000,
      },
      (signal) => useAuthStore.getState().restoreSessionVault(signal),
    );
    if (restored !== "account_required") return restored;

    transitionStartup("loading_account");
    return attempt.operation(
      {
        callSite: "startup.loadRestoredAccount",
        stage: "loading_account",
        transport: "http",
        destinationHostname,
        endpointCategory: "current_account",
        timeoutMs: 20_000,
      },
      (signal) => useAuthStore.getState().loadRestoredAccount(signal),
    );
  }

  async function detectInstance(attempt: StartupAttempt): Promise<void> {
    const active = get().activeConnection;
    if (!active) {
      set({ phase: "not_connected", route: "welcome", bootstrap: null });
      finishStartup(attempt);
      return;
    }

    set({ phase: "detecting_instance", route: "loading", errorMessage: null });
    setRuntimeEndpoints(active.baseUrl);
    const destinationHostname = hostnameOf(active.baseUrl);
    const local = isLocalInstanceAddress(active.baseUrl);
    // Only wait for a local instance to boot when the user explicitly chose
    // it; a migrated or legacy entry gets one probe and a real error screen.
    // A remote one gets a few: the network is often not up yet right after boot.
    const attempts = !local ? REMOTE_ATTEMPTS : active.origin === "user" ? LOCAL_WAIT_ATTEMPTS : 1;
    const deadline = Date.now() + STARTUP_DEADLINE_MS;
    let lastFailure: Extract<InstanceProbeResult, { ok: false }> | null = null;

    for (let index = 0; index < attempts; index += 1) {
      if (index > 0) {
        if (local) set({ phase: "waiting_for_instance", route: "waiting" });
        const delay = Math.min(1_000 * 2 ** (index - 1), 5_000, deadline - Date.now());
        if (delay <= 0) throw new StartupTimeoutError("checking_instance", STARTUP_DEADLINE_MS);
        await abortableDelay(delay, attempt.signal);
      }

      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        throw new StartupTimeoutError("checking_instance", STARTUP_DEADLINE_MS);
      }
      transitionStartup("checking_instance");
      const probeTimeoutMs = Math.min(PROBE_TIMEOUT_MS, remaining);
      try {
        const probe = await attempt.operation(
          {
            callSite: "startup.probeInstance",
            stage: "checking_instance",
            transport: "http",
            destinationHostname,
            endpointCategory: "instance_bootstrap",
            // Longer than the probe's own limit, which reports a timeout the loop can retry.
            // Equal limits raced, and losing that race ended on the error screen.
            timeoutMs: probeTimeoutMs + 1_000,
          },
          async (signal) => {
            const result = await probeInstance(active.apiBaseUrl, probeTimeoutMs, signal);
            if (!result.ok) throw new InstanceProbeFailure(result);
            return result;
          },
        );

        transitionStartup("checking_compatibility");
        const updated: SavedInstanceConnection = {
          ...active,
          instanceName: probe.bootstrap.instanceName,
          isLocal: local,
          lastConnectedAt: new Date().toISOString(),
        };
        const settings = await attempt.operation(
          {
            callSite: "startup.persistCompatibleInstance",
            stage: "checking_compatibility",
            transport: "ipc",
            destinationHostname,
            endpointCategory: "instance_connection_settings",
            timeoutMs: IPC_TIMEOUT_MS,
          },
          () => window.orrbit.instance.add(updated),
        );
        if (!attempt.isActive()) return;
        set({
          connectionSettings: settings,
          activeConnection: activeConnectionFrom(settings),
          bootstrap: probe.bootstrap,
        });

        const authResult = await restoreAuthentication(attempt, destinationHostname);
        if (!attempt.isActive()) return;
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
        finishStartup(attempt);
        return;
      } catch (error) {
        if (!(error instanceof InstanceProbeFailure)) throw error;
        lastFailure = error.result;
      }

      if (index === 0 && ["timeout", "network", "server_error"].includes(lastFailure.code)) {
        const restored = await restoreAuthentication(attempt, destinationHostname);
        if (restored === "authenticated" || restored === "unreachable") {
          set({
            phase: "authenticated",
            route: "app",
            errorMessage: null,
            explicitRoute: null,
          });
          finishStartup(attempt);
          return;
        }
      }
      if (!local && ["incompatible", "not_orrbit"].includes(lastFailure.code)) break;
    }

    const phase = lastFailure ? mapProbeFailure(lastFailure) : "unreachable";
    const category =
      lastFailure?.code === "timeout" ? "STARTUP_NETWORK_TIMEOUT" : "STARTUP_NETWORK_ERROR";
    set({
      phase,
      bootstrap: null,
      route: phase === "unreachable" ? "unreachable" : "error",
      stage: "failed",
      failedStage: "checking_instance",
      errorCode: category,
      errorMessage: lastFailure?.message ?? "Orrbit could not reach this instance.",
      explicitRoute: null,
    });
  }

  function runStartup(replace: boolean, loadConfiguration: boolean): Promise<void> {
    return startupCoordinator.start(
      "application-startup",
      async (attempt) => {
        set({
          phase: "initializing",
          route: "loading",
          probing: true,
          errorMessage: null,
          errorCode: null,
          failedStage: null,
          explicitRoute: null,
          userRequestedConnect: false,
        });
        try {
          if (loadConfiguration) {
            transitionStartup("loading_configuration");
            const settings = await attempt.operation(
              {
                callSite: "startup.loadInstanceConfiguration",
                stage: "loading_configuration",
                transport: "ipc",
                endpointCategory: "instance_connection_settings",
                timeoutMs: IPC_TIMEOUT_MS,
              },
              async () =>
                migrateDefaultConnectionIfNeeded(await window.orrbit.instance.getConnection()),
            );
            if (!attempt.isActive()) return;
            const active = activeConnectionFrom(settings);
            set({ connectionSettings: settings, activeConnection: active });
            if (!active) {
              set({ phase: "not_connected", route: "welcome", bootstrap: null });
              finishStartup(attempt);
              return;
            }
            setRuntimeEndpoints(active.baseUrl);
            api.setTokens(null);
          }
          await detectInstance(attempt);
        } catch (error) {
          failStartup(attempt, error, "Orrbit could not start.");
        } finally {
          if (attempt.isActive()) set({ probing: false });
        }
      },
      replace,
    );
  }

  return {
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

    initialize() {
      return runStartup(false, true);
    },

    retryDetection() {
      return runStartup(true, false);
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
      startupCoordinator.cancel("instance_switch");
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
        isLocal: isLocalInstanceAddress(parsed.baseUrl),
        origin: "user",
        lastConnectedAt: new Date().toISOString(),
      };

      await import("../lib/voice-session-manager.js").then(({ voiceSessionManager }) =>
        voiceSessionManager.disconnect(),
      );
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
      startupCoordinator.cancel("instance_switch");
      await import("../lib/voice-session-manager.js").then(({ voiceSessionManager }) =>
        voiceSessionManager.disconnect(),
      );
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
  };
});
