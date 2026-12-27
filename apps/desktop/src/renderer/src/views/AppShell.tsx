import { lazy, Suspense, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { AccessibilityAnnouncer } from "../components/AccessibilityAnnouncer.js";
import { ContextMenuRoot } from "../components/context-menu/ContextMenu.js";
import { ConversationList } from "../components/conversation/ConversationList.js";
import { ConversationView } from "../components/conversation/ConversationView.js";
import { DmShell } from "../components/dm/DmShell.js";
import { CollapsiblePanelToggle } from "../components/layout/CollapsiblePanelToggle.js";
import { ConnectionBanner } from "../components/layout/ConnectionBanner.js";
import { LayoutOverlays } from "../components/layout/LayoutOverlays.js";
import { ShowSidebarButton } from "../components/layout/LayoutPanelControls.js";
import { MobileBackBar } from "../components/layout/MobileBackBar.js";
import { NavigationSidebar } from "../components/layout/NavigationSidebar.js";
import { RightContextPanel } from "../components/layout/RightContextPanel.js";
import { WorkspaceMembersPanel } from "../components/layout/WorkspaceMembersPanel.js";
import { WorkspaceRail } from "../components/layout/WorkspaceRail.js";
import { WorkspaceSearchDialog } from "../components/search/WorkspaceSearch.js";
import { ThreadPanel } from "../components/thread/ThreadPanel.js";
import { CenteredSpinner } from "../components/ui/Spinner.js";
import { ToastHost } from "../components/ui/ToastHost.js";
import { IncomingCallHost } from "../components/voice/IncomingCallHost.js";
import { VoiceControlPanel } from "../components/voice/VoiceControlPanel.js";
import { usePresenceActivity } from "../hooks/usePresenceActivity.js";
import { usePreventWindowFileNavigation } from "../hooks/usePreventWindowFileNavigation.js";
import { cn } from "../lib/cn.js";
import {
  hasFeatureFlagSnapshot,
  isFeatureEnabled,
  subscribeFeatureFlags,
} from "../lib/feature-flags.js";
import { offlineAccountId } from "../lib/offline-account.js";
import { useAuthStore } from "../store/auth.js";
import { useChatStore } from "../store/chat.js";
import { useConnectionStore } from "../store/connection.js";
import { useConversationStore } from "../store/conversations.js";
import { useDmStore } from "../store/dm.js";
import { useNotificationStore } from "../store/notifications.js";
import { useSettingsStore } from "../store/settings.js";
import { useThreadStore } from "../store/thread.js";
import { useUiStore } from "../store/ui.js";
import { HomeView } from "./HomeView.js";

const SettingsPage = lazy(() =>
  import("./SettingsPage.js").then((m) => ({ default: m.SettingsPage })),
);

export function AppShell() {
  const { t } = useTranslation();
  const accountId = useAuthStore((s) => (s.user ? offlineAccountId(s.user.id) : null));
  const workspaces = useChatStore((s) => s.workspaces);
  const loadingWorkspaces = useChatStore((s) => s.loadingWorkspaces);
  const activeWorkspaceId = useChatStore((s) => s.activeWorkspaceId);
  const activeChannelId = useChatStore((s) => s.activeChannelId);
  const chatError = useChatStore((s) => s.error);
  const setConversationWorkspace = useConversationStore((s) => s.setWorkspace);
  const conversationError = useConversationStore((s) => s.error);
  const dmError = useDmStore((s) => s.error);
  const connected = useConnectionStore((s) => s.phase === "connected");
  const anyError = chatError ?? conversationError ?? dmError;
  // While the connection banner says the server is out of reach, "cannot reach the server"
  // from a store only repeats it.
  const storeError =
    anyError &&
    !connected &&
    (anyError === t("errors.offline") || anyError === t("errors.reconnecting"))
      ? null
      : anyError;
  const activeSelection = useUiStore((s) => s.activeSelection);
  const activeView = useUiStore((s) => s.activeView);
  const selectUiChannel = useUiStore((s) => s.selectChannel);
  const collapsed = useUiStore((s) => s.conversationsPanelCollapsed);
  const operationsDeskCollapsed = useUiStore((s) => s.operationsDeskCollapsed);
  const mobilePane = useUiStore((s) => s.mobilePane);
  const toggleConversationsPanel = useUiStore((s) => s.toggleConversationsPanel);
  const clearSelection = useUiStore((s) => s.clearSelection);
  const hydrateConversationsPanel = useUiStore((s) => s.hydrateConversationsPanel);

  const machine = useSettingsStore((s) => s.machine);
  const hydrateMachine = useSettingsStore((s) => s.hydrateMachine);
  const [, setFeatureRevision] = useState(0);
  const dmView = activeView === "dm" || activeSelection?.kind === "dm";
  const homeView = activeView === "home";
  const backendTemporarilyUnavailable =
    hasFeatureFlagSnapshot() && !isFeatureEnabled("backendCompatibility");

  usePresenceActivity();
  usePreventWindowFileNavigation();

  useEffect(() => subscribeFeatureFlags(() => setFeatureRevision((value) => value + 1)), []);

  useEffect(() => {
    if (!accountId) return;
    const flushDrafts = () => {
      const drafts = useDmStore.getState().draftsByConversation;
      for (const [conversationId, draft] of Object.entries(drafts)) {
        if (
          !draft.content &&
          !draft.replyToMessageId &&
          !(draft.quotedMessageIds?.length ?? 0) &&
          !(draft.attachmentPlaceholders?.length ?? 0)
        ) {
          continue;
        }
        void window.orrbit.offline.putDraft({
          key: `dm:${conversationId}`,
          accountId,
          kind: "dm",
          targetId: conversationId,
          content: draft.content,
          replyToMessageId: draft.replyToMessageId,
          quotedMessageIds: draft.quotedMessageIds,
          attachmentPlaceholders: draft.attachmentPlaceholders,
          updatedAt: new Date().toISOString(),
        });
      }
    };
    window.addEventListener("beforeunload", flushDrafts);
    window.addEventListener("orrbit:flush-drafts", flushDrafts);
    return () => {
      window.removeEventListener("beforeunload", flushDrafts);
      window.removeEventListener("orrbit:flush-drafts", flushDrafts);
    };
  }, [accountId]);

  useEffect(() => {
    if (activeChannelId) {
      void useNotificationStore.getState().markActiveChannelRead();
    }
  }, [activeChannelId]);

  useEffect(() => {
    void hydrateMachine();
  }, [hydrateMachine]);

  useEffect(() => {
    if (machine) hydrateConversationsPanel(machine);
  }, [machine, hydrateConversationsPanel]);

  useEffect(() => {
    void setConversationWorkspace(activeWorkspaceId);
  }, [activeWorkspaceId, setConversationWorkspace]);

  // Follow the chat store when its channel changes (workspace load/switch). Reading the UI
  // state imperatively matters: re-running on selection changes would undo "show inbox".
  useEffect(() => {
    const ui = useUiStore.getState();
    if (activeChannelId && !ui.activeSelection && ui.activeView === "workspace") {
      selectUiChannel(activeChannelId);
    }
  }, [activeChannelId, selectUiChannel]);

  const activeWorkspace = workspaces.find((w) => w.id === activeWorkspaceId);
  const conversationsEnabled = activeWorkspace?.conversationsEnabled ?? true;
  const activeThreadId = useThreadStore((s) => s.activeThreadId);
  const rightPanelOpen = useUiStore((s) => s.isRightPanelOpen);

  useEffect(() => {
    if (!conversationsEnabled && activeSelection?.kind === "conversation") {
      const firstChannel = useChatStore.getState().channels[0];
      if (firstChannel) {
        void useChatStore.getState().selectChannel(firstChannel.id);
        selectUiChannel(firstChannel.id);
      } else {
        clearSelection();
      }
    }
  }, [conversationsEnabled, activeSelection, selectUiChannel, clearSelection]);

  // Zero-workspace accounts stay on Orrbit Home — never a dead workspace gate.
  useEffect(() => {
    if (!loadingWorkspaces && workspaces.length === 0 && activeView === "workspace") {
      useUiStore.getState().selectHome();
    }
  }, [loadingWorkspaces, workspaces.length, activeView]);

  if (loadingWorkspaces && workspaces.length === 0) {
    return <CenteredSpinner label={t("home.loadingWorkspaces")} />;
  }

  const settingsView = activeView === "settings";
  const showWorkspaceChrome = !homeView && !dmView && !settingsView && workspaces.length > 0;
  const channelOpen = activeSelection?.kind === "channel";
  const conversationSelected = activeSelection?.kind === "conversation";
  // Phones and narrow windows (max-md): the lists, or what is open, never both.
  const mobileMain = mobilePane === "main" && (showWorkspaceChrome || dmView);
  const mobileList = mobilePane === "list" && showWorkspaceChrome;

  return (
    <div className="relative flex h-full w-full overflow-hidden bg-bg-sidebar md:min-w-[860px]">
      {backendTemporarilyUnavailable && (
        <div
          role="alert"
          className="fixed inset-x-0 top-0 z-[101] border-b border-danger/40 bg-bg-panel px-4 py-2 text-center text-sm text-content shadow-md"
        >
          {t("connection.compatibilityPaused")}
        </div>
      )}
      <div className={cn("flex shrink-0", mobileMain && "max-md:hidden")}>
        <WorkspaceRail />
      </div>
      {/* Everything right of the rail is one raised surface with a soft top-left corner. */}
      <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden rounded-tl-xl border-l border-t border-border-subtle bg-bg-panel max-md:rounded-none">
        {showWorkspaceChrome && (
          <div
            className={cn(
              "mobile-pane flex min-h-0 max-md:min-w-0",
              operationsDeskCollapsed && "md:hidden",
              mobileList ? "max-md:flex-1" : "max-md:hidden",
            )}
          >
            <NavigationSidebar />
          </div>
        )}
        <div
          className={cn(
            "relative flex min-h-0 min-w-0 flex-1 flex-col",
            mobileList && "max-md:hidden",
          )}
        >
          {mobileMain && <MobileBackBar />}
          <ConnectionBanner />
          {settingsView ? (
            <Suspense fallback={<CenteredSpinner label={t("common.starting")} />}>
              <SettingsPage />
            </Suspense>
          ) : homeView || workspaces.length === 0 ? (
            <HomeView />
          ) : dmView ? (
            <DmShell />
          ) : (
            <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
              {conversationsEnabled && !channelOpen && (
                <div
                  className={cn(
                    "mobile-pane flex min-h-0",
                    conversationSelected ? "max-md:hidden" : "max-md:min-w-0 max-md:flex-1",
                  )}
                >
                  <ConversationList />
                </div>
              )}
              <div
                className={cn(
                  "relative flex min-h-0 min-w-0 flex-1 flex-col",
                  !channelOpen && !conversationSelected && "max-md:hidden",
                )}
              >
                {!channelOpen && (collapsed || operationsDeskCollapsed) && (
                  <div className="absolute left-2 top-2 z-20 flex items-center gap-1 rounded-md bg-bg-panel shadow-theme">
                    <ShowSidebarButton />
                    {collapsed && conversationsEnabled && (
                      <CollapsiblePanelToggle
                        collapsed={collapsed}
                        onToggle={() => void toggleConversationsPanel()}
                      />
                    )}
                  </div>
                )}
                <ConversationView />
              </div>
              {channelOpen ? (
                activeThreadId ? (
                  <div className="mobile-overlay-panels flex shrink-0">
                    <ThreadPanel />
                  </div>
                ) : (
                  <div className="flex shrink-0 max-md:hidden">
                    <WorkspaceMembersPanel />
                  </div>
                )
              ) : activeSelection?.kind === "conversation" && rightPanelOpen ? (
                <div className="flex shrink-0 max-md:hidden">
                  <RightContextPanel />
                </div>
              ) : null}
            </div>
          )}
        </div>
      </div>
      {storeError && (
        <div className="pointer-events-none absolute inset-x-0 bottom-20 z-40 flex justify-center px-4">
          <div
            role="status"
            className="max-w-xl rounded-lg border border-danger/30 bg-danger-muted px-3 py-2 text-xs text-danger-fg shadow-theme"
          >
            {storeError}
          </div>
        </div>
      )}
      <WorkspaceSearchDialog />
      <ContextMenuRoot />
      <IncomingCallHost />
      <VoiceControlPanel />
      <AccessibilityAnnouncer />
      <LayoutOverlays />
      <ToastHost />
    </div>
  );
}
