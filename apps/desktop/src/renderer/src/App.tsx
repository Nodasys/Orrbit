import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useAuthStore } from "./store/auth.js";
import { useChatStore } from "./store/chat.js";
import { useConversationStore } from "./store/conversations.js";
import { useUiStore } from "./store/ui.js";
import { useSettingsStore } from "./store/settings.js";
import { useStartupStore } from "./store/startup.js";
import { startAppActivityBridge } from "./store/app-activity.js";
import { AppShell } from "./views/AppShell.js";
import { SetupWizardView } from "./views/SetupWizardView.js";
import { CenteredSpinner } from "./components/ui/Spinner.js";
import { ErrorBoundary } from "./components/ErrorBoundary.js";
import { WelcomeView } from "./views/startup/WelcomeView.js";
import { ConnectView } from "./views/startup/ConnectView.js";
import { UnconfiguredInstanceView } from "./views/startup/UnconfiguredInstanceView.js";
import { ConnectionErrorView } from "./views/startup/ConnectionErrorView.js";
import { WaitingForInstanceView } from "./views/startup/WaitingForInstanceView.js";
import { CommandHost } from "./commands/CommandHost.js";
import { DesktopUpdateHost } from "./components/updates/DesktopUpdateHost.js";
import { EntryAuthView } from "./views/entry/EntryAuthView.js";
import { OnboardingView } from "./views/entry/OnboardingView.js";
import type { DeepLinkPayload } from "../../preload/bridge-types.js";
import { useDesktopIntegration } from "./hooks/useDesktopIntegration.js";
import { outbox } from "./lib/outbox.js";
import { flushPendingActivation, handleActivation } from "./lib/activation-router.js";

const SettingsPage = lazy(() =>
  import("./views/SettingsPage.js").then((m) => ({ default: m.SettingsPage })),
);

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
  const { t } = useTranslation();
  const { route, initialize, completeSetup } = useStartupStore();
  const activeView = useUiStore((s) => s.activeView);
  const activeSelection = useUiStore((s) => s.activeSelection);
  const [bootstrapped, setBootstrapped] = useState(false);
  const markedHealthy = useRef(false);
  const healthyTimer = useRef<number | null>(null);

  useEffect(() => startAppActivityBridge(), []);

  useEffect(() => {
    const handle = (payload: DeepLinkPayload) => handleActivation(payload);
    const unsubscribe = window.orrbit.deepLinks.subscribe(handle);
    void window.orrbit.deepLinks.getPending().then((payload) => {
      if (payload) handle(payload);
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    void window.orrbit.recovery.get().then((recovery) => {
      if (["home", "workspace", "settings", "dm"].includes(recovery.lastContext.activeView ?? "")) {
        useUiStore.setState({
          activeView: recovery.lastContext.activeView as "home" | "workspace" | "settings" | "dm",
          activeSelection: recovery.lastContext.selection,
        });
      }
    });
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
      if (!startup.bootstrap?.configured) {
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
      resetAccount();
    }
  }, [status, resetChat, resetConversations, resetUi, resetAccount]);

  if (!bootstrapped || route === "loading") {
    return (
      <div className="h-full w-full bg-bg">
        <CenteredSpinner label={t("common.starting")} />
      </div>
    );
  }

  if (route === "app" && status === "authenticated") {
    return <AuthenticatedApp />;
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
  const activeView = useUiStore((s) => s.activeView);
  const compatibility = useStartupStore((s) => s.bootstrap?.compatibility ?? null);
  const { t } = useTranslation();

  return (
    <ErrorBoundary>
      <DesktopUpdateHost>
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
        {activeView === "settings" ? (
          <Suspense fallback={<CenteredSpinner label={t("common.starting")} />}>
            <SettingsPage />
          </Suspense>
        ) : (
          <AppShell />
        )}
      </DesktopUpdateHost>
    </ErrorBoundary>
  );
}
