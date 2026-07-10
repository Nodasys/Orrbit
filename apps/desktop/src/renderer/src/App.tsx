import { useEffect } from "react";
import { useAuthStore } from "./store/auth.js";
import { useChatStore } from "./store/chat.js";
import { useConversationStore } from "./store/conversations.js";
import { useUiStore } from "./store/ui.js";
import { useSettingsStore } from "./store/settings.js";
import { AuthView } from "./views/AuthView.js";
import { AppShell } from "./views/AppShell.js";
import { SettingsPage } from "./views/SettingsPage.js";
import { CenteredSpinner } from "./components/ui/Spinner.js";
import { ErrorBoundary } from "./components/ErrorBoundary.js";
import { useTranslation } from "react-i18next";

export function App() {
  const status = useAuthStore((s) => s.status);
  const bootstrap = useAuthStore((s) => s.bootstrap);
  const resetChat = useChatStore((s) => s.reset);
  const resetConversations = useConversationStore((s) => s.reset);
  const resetUi = useUiStore((s) => s.reset);
  const hydrateMachine = useSettingsStore((s) => s.hydrateMachine);
  const hydrateAccount = useSettingsStore((s) => s.hydrateAccount);
  const resetAccount = useSettingsStore((s) => s.resetAccount);
  const { t } = useTranslation();

  useEffect(() => {
    void hydrateMachine();
    void bootstrap();
  }, [bootstrap, hydrateMachine]);

  useEffect(() => {
    if (status === "authenticated") void hydrateAccount();
  }, [status, hydrateAccount]);

  // Clear chat state whenever the user signs out.
  useEffect(() => {
    if (status === "unauthenticated") {
      resetChat();
      resetConversations();
      resetUi();
      resetAccount();
    }
  }, [status, resetChat, resetConversations, resetUi, resetAccount]);

  if (status === "loading") {
    return (
      <div className="h-full w-full bg-bg">
        <CenteredSpinner label={t("common.starting")} />
      </div>
    );
  }

  return status === "authenticated" ? <AuthenticatedApp /> : <AuthView />;
}

function AuthenticatedApp() {
  const activeView = useUiStore((s) => s.activeView);

  return (
    <ErrorBoundary>
      {activeView === "settings" ? <SettingsPage /> : <AppShell />}
    </ErrorBoundary>
  );
}
