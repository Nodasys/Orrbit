import { lazy, Suspense, useEffect, useState } from "react";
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
import { LoginView } from "./views/startup/LoginView.js";
import { UnconfiguredInstanceView } from "./views/startup/UnconfiguredInstanceView.js";
import { ConnectionErrorView } from "./views/startup/ConnectionErrorView.js";
import { WaitingForInstanceView } from "./views/startup/WaitingForInstanceView.js";
import { CommandHost } from "./commands/CommandHost.js";
import { DesktopUpdateHost } from "./components/updates/DesktopUpdateHost.js";

const SettingsPage = lazy(() =>
  import("./views/SettingsPage.js").then((m) => ({ default: m.SettingsPage })),
);

export function App() {
  const status = useAuthStore((s) => s.status);
  const resetChat = useChatStore((s) => s.reset);
  const resetConversations = useConversationStore((s) => s.reset);
  const resetUi = useUiStore((s) => s.reset);
  const hydrateMachine = useSettingsStore((s) => s.hydrateMachine);
  const hydrateAccount = useSettingsStore((s) => s.hydrateAccount);
  const resetAccount = useSettingsStore((s) => s.resetAccount);
  const { t } = useTranslation();
  const { route, initialize, completeSetup } = useStartupStore();
  const [bootstrapped, setBootstrapped] = useState(false);

  useEffect(() => startAppActivityBridge(), []);

  useEffect(() => {
    void hydrateMachine();
    void initialize().finally(() => setBootstrapped(true));
  }, [hydrateMachine, initialize]);

  useEffect(() => {
    if (status === "authenticated") {
      useStartupStore.setState({ route: "app", phase: "authenticated", explicitRoute: null });
    }
  }, [status]);

  useEffect(() => {
    if (status === "authenticated") void hydrateAccount();
  }, [status, hydrateAccount]);

  useEffect(() => {
    if (status === "unauthenticated") {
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
        <SetupWizardView
          onComplete={() => {
            void completeSetup();
          }}
        />
      </div>
    );
  }

  switch (route) {
    case "connect":
      return <ConnectView />;
    case "login":
      return <LoginView />;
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
  const { t } = useTranslation();

  return (
    <ErrorBoundary>
      <CommandHost />
      <DesktopUpdateHost />
      {activeView === "settings" ? (
        <Suspense fallback={<CenteredSpinner label={t("common.starting")} />}>
          <SettingsPage />
        </Suspense>
      ) : (
        <AppShell />
      )}
    </ErrorBoundary>
  );
}
