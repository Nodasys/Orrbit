import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { DeepLinkPayload } from "../../preload/bridge-types.js";
import { CommandHost } from "./commands/CommandHost.js";
import { ErrorBoundary } from "./components/ErrorBoundary.js";
import { TabBar } from "./components/layout/TabBar.js";
import { Spinner } from "./components/ui/Spinner.js";
import { DesktopUpdateHost } from "./components/updates/DesktopUpdateHost.js";
import { useDesktopIntegration } from "./hooks/useDesktopIntegration.js";
import { flushPendingActivation, handleActivation } from "./lib/activation-router.js";
import { connectionManager } from "./lib/connection-manager.js";
import { hydrateFeatureFlags, subscribeFeatureFlags } from "./lib/feature-flags.js";
import { startLocalIndexer } from "./lib/local-index.js";
import { startLocalSnapshots } from "./lib/local-snapshots.js";
import { offlineAccountId } from "./lib/offline-account.js";
import { outbox } from "./lib/outbox.js";
import type { StartupStage } from "./lib/startup-control.js";
import type { StartupRoute } from "./lib/startup-routing.js";
import { syncManager } from "./lib/sync-manager.js";
import { startAppActivityBridge } from "./store/app-activity.js";
import { useAuthStore } from "./store/auth.js";
import { useChatStore } from "./store/chat.js";
import { useConnectionStore } from "./store/connection.js";
import { useConversationStore } from "./store/conversations.js";
import { useDmStore } from "./store/dm.js";
import { startListeningPublisher } from "./store/listening.js";
import { useNotificationStore } from "./store/notifications.js";
import { ensurePresenceSocketBinding } from "./store/presence.js";
import { useSettingsStore } from "./store/settings.js";
import { useStartupStore } from "./store/startup.js";
import { useTabsStore } from "./store/tabs.js";
import { useThreadStore } from "./store/thread.js";
import { useUiStore } from "./store/ui.js";
import { useVoiceStore } from "./store/voice.js";
import { AppShell } from "./views/AppShell.js";
import { EntryAuthView } from "./views/entry/EntryAuthView.js";
import { OnboardingView } from "./views/entry/OnboardingView.js";
import { SetupWizardView } from "./views/SetupWizardView.js";
import { ConnectionErrorView } from "./views/startup/ConnectionErrorView.js";
import { ConnectView } from "./views/startup/ConnectView.js";
import { UnconfiguredInstanceView } from "./views/startup/UnconfiguredInstanceView.js";
import { WaitingForInstanceView } from "./views/startup/WaitingForInstanceView.js";
import { WelcomeView } from "./views/startup/WelcomeView.js";

export function App() {
  useDesktopIntegration();
  const status = useAuthStore((s) => s.status);
  const user = useAuthStore((s) => s.user);
  const resetChat = useChatStore((s) => s.reset);
  const resetConversations = useConversationStore((s) => s.reset);
  const resetUi = useUiStore((s) => s.reset);
  const hydrateMachine = useSettingsStore((s) => s.hydrateMachine);
  const hydrateAccount = useSettingsStore((s) => s.hydrateAccount);
  const resetAccount = useSettingsStore((s) => s.resetAccount);
  const { route, stage, initialize, completeSetup } = useStartupStore();
  const activeView = useUiStore((s) => s.activeView);
  const activeSelection = useUiStore((s) => s.activeSelection);
  const [bootstrapped, setBootstrapped] = useState(false);
  const [showStartupDetail, setShowStartupDetail] = useState(false);
  const markedHealthy = useRef(false);
  const healthyTimer = useRef<number | null>(null);

  useEffect(() => startAppActivityBridge(), []);

  useEffect(() => {
    if (bootstrapped && route !== "loading") {
      setShowStartupDetail(false);
      return;
    }
    const timer = window.setTimeout(() => setShowStartupDetail(true), 700);
    return () => window.clearTimeout(timer);
  }, [bootstrapped, route]);

  useEffect(() => {
    const handle = (payload: DeepLinkPayload) => handleActivation(payload);
    const unsubscribe = window.orrbit.deepLinks.subscribe(handle);
    void window.orrbit.deepLinks.getPending().then((payload) => {
      if (payload) handle(payload);
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    // Always land on Orrbit Home (dashboard) at cold start.
    // Deep links still override afterward via the deepLinks subscription.
    useUiStore.getState().selectHome();
    void hydrateMachine();
    void initialize().finally(() => setBootstrapped(true));
  }, [hydrateMachine, initialize]);

  useEffect(() => {
    if (!bootstrapped || route === "loading") return;
    const context = { activeView, route, selection: activeSelection };
    void window.orrbit.recovery.saveContext(context);
    if (!markedHealthy.current && healthyTimer.current === null) {
      healthyTimer.current = window.setTimeout(() => {
        const ui = useUiStore.getState();
        const startup = useStartupStore.getState();
        markedHealthy.current = true;
        void window.orrbit.recovery.markHealthy({
          activeView: ui.activeView,
          route: startup.route,
          selection: ui.activeSelection,
        });
      }, 5_000);
    }
  }, [activeSelection, activeView, bootstrapped, route]);

  useEffect(() => {
    if (status === "authenticated") {
      flushPendingActivation();
      const startup = useStartupStore.getState();
      if (startup.bootstrap && !startup.bootstrap.configured) {
        useStartupStore.setState({
          phase: "instance_not_configured",
          route: startup.explicitRoute === "setup" ? "setup" : "unconfigured",
        });
        return;
      }
      const route =
        startup.pendingDeepLink?.action === "invitation"
          ? "invitation"
          : (user?.onboardingVersion ?? 0) < 1
            ? "onboarding"
            : "app";
      useStartupStore.setState({ route, phase: "authenticated", explicitRoute: null });
    } else if (status === "unauthenticated") {
      const startup = useStartupStore.getState();
      if (startup.route === "app" || startup.route === "onboarding") {
        useStartupStore.setState({
          phase: startup.bootstrap?.configured ? "unauthenticated" : "instance_not_configured",
          route: startup.bootstrap?.configured ? "login" : "unconfigured",
          explicitRoute: null,
        });
      }
    }
  }, [status, user?.onboardingVersion]);

  useEffect(() => {
    if (status === "authenticated" && useStartupStore.getState().bootstrap?.configured) {
      void hydrateAccount();
    }
  }, [status, hydrateAccount]);

  useEffect(() => {
    if (status === "unauthenticated") {
      outbox.reset();
      resetChat();
      resetConversations();
      resetUi();
      useTabsStore.getState().reset();
      resetAccount();
    }
  }, [status, resetChat, resetConversations, resetUi, resetAccount]);

  if (bootstrapped && route === "app" && status === "authenticated") {
    return <AuthenticatedApp />;
  }

  return (
    <>
      {/* The window has no native title bar: keep it draggable before the tab strip exists. */}
      <div aria-hidden className="app-drag fixed inset-x-0 top-0 z-[200] h-9" />
      <UnauthenticatedRoute
        ready={bootstrapped && route !== "loading"}
        route={route}
        stage={stage}
        showStartupDetail={showStartupDetail}
        completeSetup={completeSetup}
      />
    </>
  );
}

function UnauthenticatedRoute({
  ready,
  route,
  stage,
  showStartupDetail,
  completeSetup,
}: {
  ready: boolean;
  route: StartupRoute;
  stage: StartupStage;
  showStartupDetail: boolean;
  completeSetup: () => Promise<void>;
}) {
  const { t } = useTranslation();
  if (!ready) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-bg text-content-muted">
        <Spinner />
        <span className="text-sm">{t("common.starting")}</span>
        {showStartupDetail && stage !== "failed" && (
          <span className="text-xs text-content-faint">
            {t(`startup.progress.${stage}`, { defaultValue: t("startup.progress.initializing") })}
          </span>
        )}
      </div>
    );
  }

  if (route === "setup") {
    return (
      <div className="h-full min-h-0 w-full overflow-hidden">
        <SetupWizardView onComplete={completeSetup} />
      </div>
    );
  }

  switch (route) {
    case "connect":
      return <ConnectView />;
    case "login":
    case "register":
    case "verify":
    case "recovery":
    case "invitation":
      return <EntryAuthView mode={route} />;
    case "onboarding":
      return <OnboardingView />;
    case "unconfigured":
      return <UnconfiguredInstanceView />;
    case "unreachable":
    case "error":
      return <ConnectionErrorView />;
    case "waiting":
      return <WaitingForInstanceView />;
    case "welcome":
    default:
      return <WelcomeView />;
  }
}

function AuthenticatedApp() {
  const activeTabId = useTabsStore((s) => s.activeId);
  const compatibility = useStartupStore((s) => s.bootstrap?.compatibility ?? null);
  const { t } = useTranslation();

  return (
    <ErrorBoundary>
      <DesktopUpdateHost>
        <AuthenticatedRuntime />
        <CommandHost />
        {compatibility &&
          ["update_required", "upgrade_recommended", "restricted"].includes(
            compatibility.status,
          ) && (
            <div
              role="alert"
              className="fixed inset-x-0 top-0 z-[100] flex items-center justify-center gap-3 border-b border-warning/40 bg-bg-panel px-4 py-2 text-sm text-content shadow-md"
            >
              <span>{compatibility.message}</span>
              {compatibility.status === "update_required" && (
                <button
                  type="button"
                  className="rounded bg-brand px-3 py-1 text-white"
                  onClick={() => void window.orrbit.updates?.check()}
                >
                  {t("updates.actions.check")}
                </button>
              )}
            </div>
          )}
        <div className="flex h-full min-h-0 w-full flex-col">
          <TabBar />
          <div
            id="orrbit-tab-panel"
            role="tabpanel"
            aria-labelledby={`orrbit-tab-${activeTabId}`}
            className="min-h-0 min-w-0 flex-1"
          >
            <AppShell />
          </div>
        </div>
      </DesktopUpdateHost>
    </ErrorBoundary>
  );
}

function AuthenticatedRuntime() {
  const attachDmRealtime = useDmStore((state) => state.attachRealtime);
  const attachChannelRealtime = useChatStore((state) => state.attachRealtime);
  const attachConversationRealtime = useConversationStore((state) => state.attachRealtime);
  const loadWorkspaces = useChatStore((state) => state.loadWorkspaces);
  const initializeVoice = useVoiceStore((state) => state.initialize);
  const hydrateConnection = useConnectionStore((state) => state.hydrate);
  const sessionValid = useConnectionStore((state) => state.sessionValid);
  const connectionPhase = useConnectionStore((state) => state.phase);
  const lastError = useConnectionStore((state) => state.lastError);
  const logout = useAuthStore((state) => state.logout);
  const accountId = useAuthStore((s) => (s.user ? offlineAccountId(s.user.id) : null));
  const syncAccountId = useAuthStore((s) => s.user?.id ?? null);

  useEffect(() => hydrateConnection(), [hydrateConnection]);
  useEffect(() => useNotificationStore.getState().hydrate(), []);
  useEffect(() => attachDmRealtime(), [attachDmRealtime]);
  useEffect(() => initializeVoice(), [initializeVoice]);
  useEffect(() => ensurePresenceSocketBinding(), []);
  useEffect(() => startListeningPublisher(), []);
  useEffect(() => startLocalIndexer(), []);
  useEffect(() => startLocalSnapshots(), []);

  // Channel/conversation binders stay mounted while Settings is open so realtime is not dropped.
  useEffect(() => {
    void loadWorkspaces();
    const detachChannel = attachChannelRealtime();
    const detachConversation = attachConversationRealtime();
    return () => {
      detachChannel();
      detachConversation();
    };
  }, [loadWorkspaces, attachChannelRealtime, attachConversationRealtime]);

  useEffect(() => {
    if (!accountId) return;
    const unsubscribe = outbox.subscribe((event) => {
      useChatStore.getState().applyOutboxEvent(event);
      useDmStore.getState().applyOutboxEvent(event);
      useThreadStore.getState().applyOutboxEvent(event);
    });
    void outbox.hydrate(accountId);
    return unsubscribe;
  }, [accountId]);

  useEffect(() => {
    if (syncAccountId) void hydrateFeatureFlags(syncAccountId);
    return subscribeFeatureFlags(() => undefined);
  }, [syncAccountId]);

  useEffect(() => {
    if (!syncAccountId) {
      syncManager.reset();
      return;
    }
    syncManager.activate(syncAccountId);
    return syncManager.subscribe((event) =>
      useChatStore
        .getState()
        .applySyncEvent("scopeKind" in event ? event : { type: "sync.snapshot" }),
    );
  }, [syncAccountId]);

  useEffect(() => {
    const startedAt = performance.now();
    void window.orrbit.diagnostics.logStartup({
      process: "renderer",
      stage: "application_shell",
      outcome: "started",
      durationMs: 0,
    });
    const stopManager = connectionManager.start();
    const unregisterRecovery = connectionManager.registerRecoveryHook(async () => {
      await useChatStore.getState().restoreSubscriptions();
      await useConversationStore.getState().restoreSubscriptions();
      await useDmStore.getState().restoreSubscriptions();
      useThreadStore.getState().restoreSubscriptions();
    });
    const unregisterOptionalSync = connectionManager.registerRecoveryHook(
      async () => {
        await syncManager.recover();
        await useNotificationStore.getState().refreshSummary();
        await useNotificationStore
          .getState()
          .flushPendingActions()
          .catch(() => undefined);
        await outbox.flush();
      },
      { optional: true },
    );
    void window.orrbit.diagnostics.logStartup({
      process: "renderer",
      stage: "application_shell",
      outcome: "succeeded",
      durationMs: performance.now() - startedAt,
    });
    return () => {
      unregisterOptionalSync();
      unregisterRecovery();
      stopManager();
    };
  }, []);

  useEffect(() => {
    if (!sessionValid && connectionPhase === "failed" && lastError === "Session expired") {
      void logout();
    }
  }, [sessionValid, connectionPhase, lastError, logout]);

  return null;
}
