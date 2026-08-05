import { useEffect, useState } from "react";
import { AccessibilityAnnouncer } from "../components/AccessibilityAnnouncer.js";
import { ContextMenuRoot } from "../components/context-menu/ContextMenu.js";
import { ConversationList } from "../components/conversation/ConversationList.js";
import { ConversationView } from "../components/conversation/ConversationView.js";
import { DmShell } from "../components/dm/DmShell.js";
import { CollapsiblePanelToggle } from "../components/layout/CollapsiblePanelToggle.js";
import { ConnectionBanner } from "../components/layout/ConnectionBanner.js";
import { LayoutOverlays } from "../components/layout/LayoutOverlays.js";
import { LayoutPanelControls } from "../components/layout/LayoutPanelControls.js";
import { NavigationSidebar } from "../components/layout/NavigationSidebar.js";
import { RightContextPanel } from "../components/layout/RightContextPanel.js";
import { TopBarActions } from "../components/layout/TopBarActions.js";
import { WorkspaceMembersPanel } from "../components/layout/WorkspaceMembersPanel.js";
import { WorkspaceRail } from "../components/layout/WorkspaceRail.js";
import { CreateWorkspaceModal } from "../components/modals/CreateWorkspaceModal.js";
import { GlobalSearchBar } from "../components/search/GlobalSearchBar.js";
import { ThreadPanel } from "../components/thread/ThreadPanel.js";
import { Button } from "../components/ui/Button.js";
import { Icon } from "../components/ui/Icons.js";
import { CenteredSpinner } from "../components/ui/Spinner.js";
import { ToastHost } from "../components/ui/ToastHost.js";
import { IncomingCallHost } from "../components/voice/IncomingCallHost.js";
import { VoiceControlPanel } from "../components/voice/VoiceControlPanel.js";
import { usePresenceActivity } from "../hooks/usePresenceActivity.js";
import { usePreventWindowFileNavigation } from "../hooks/usePreventWindowFileNavigation.js";
import {
  hasFeatureFlagSnapshot,
  hydrateFeatureFlags,
  isFeatureEnabled,
  subscribeFeatureFlags,
} from "../lib/feature-flags.js";
import { offlineAccountId } from "../lib/offline-account.js";
import { outbox } from "../lib/outbox.js";
import { syncManager } from "../lib/sync-manager.js";
import { useAuthStore } from "../store/auth.js";
import { useChatStore } from "../store/chat.js";
import { useConversationStore } from "../store/conversations.js";
import { useDmStore } from "../store/dm.js";
import { useNotificationStore } from "../store/notifications.js";
import { ensurePresenceSocketBinding } from "../store/presence.js";
import { useSettingsStore } from "../store/settings.js";
import { useThreadStore } from "../store/thread.js";
import { useUiStore } from "../store/ui.js";
import { useVoiceStore } from "../store/voice.js";
import { HomeView } from "./HomeView.js";

export function AppShell() {
  const initializeVoice = useVoiceStore((state) => state.initialize);
  const accountId = useAuthStore((s) => (s.user ? offlineAccountId(s.user.id) : null));
  const syncAccountId = useAuthStore((s) => s.user?.id ?? null);
  const loadWorkspaces = useChatStore((s) => s.loadWorkspaces);
  const attachChannelRealtime = useChatStore((s) => s.attachRealtime);
  const attachConversationRealtime = useConversationStore((s) => s.attachRealtime);
  const workspaces = useChatStore((s) => s.workspaces);
  const loadingWorkspaces = useChatStore((s) => s.loadingWorkspaces);
  const activeWorkspaceId = useChatStore((s) => s.activeWorkspaceId);
  const activeChannelId = useChatStore((s) => s.activeChannelId);
  const chatError = useChatStore((s) => s.error);
  const setConversationWorkspace = useConversationStore((s) => s.setWorkspace);
  const conversationError = useConversationStore((s) => s.error);
  const dmError = useDmStore((s) => s.error);
  const activeSelection = useUiStore((s) => s.activeSelection);
  const activeView = useUiStore((s) => s.activeView);
  const selectUiChannel = useUiStore((s) => s.selectChannel);
  const collapsed = useUiStore((s) => s.conversationsPanelCollapsed);
  const operationsDeskCollapsed = useUiStore((s) => s.operationsDeskCollapsed);
  const toggleConversationsPanel = useUiStore((s) => s.toggleConversationsPanel);
  const clearSelection = useUiStore((s) => s.clearSelection);
  const hydrateConversationsPanel = useUiStore((s) => s.hydrateConversationsPanel);

  useEffect(() => initializeVoice(), [initializeVoice]);
  useEffect(() => ensurePresenceSocketBinding(), []);
  const machine = useSettingsStore((s) => s.machine);
  const hydrateMachine = useSettingsStore((s) => s.hydrateMachine);
  const [createOpen, setCreateOpen] = useState(false);
  const [, setFeatureRevision] = useState(0);
  const dmView = activeView === "dm" || activeSelection?.kind === "dm";
  const homeView = activeView === "home";
  const backendTemporarilyUnavailable =
    hasFeatureFlagSnapshot() && !isFeatureEnabled("backendCompatibility");

  usePresenceActivity();
  usePreventWindowFileNavigation();

  useEffect(() => {
    if (!accountId) return;
    const startedAt = performance.now();
    void window.orrbit.diagnostics.logStartup({
      process: "renderer",
      stage: "preparing_local_data",
      outcome: "started",
      durationMs: 0,
    });
    const unsubscribe = outbox.subscribe((event) => {
      useChatStore.getState().applyOutboxEvent(event);
      useDmStore.getState().applyOutboxEvent(event);
      useThreadStore.getState().applyOutboxEvent(event);
    });
    void outbox.hydrate(accountId).then(
      () =>
        window.orrbit.diagnostics.logStartup({
          process: "renderer",
          stage: "preparing_local_data",
          outcome: "succeeded",
          durationMs: performance.now() - startedAt,
        }),
      () =>
        window.orrbit.diagnostics.logStartup({
          process: "renderer",
          stage: "preparing_local_data",
          outcome: "failed",
          errorCategory: "local_data_error",
          durationMs: performance.now() - startedAt,
        }),
    );
    return unsubscribe;
  }, [accountId]);

  useEffect(() => {
    if (syncAccountId) void hydrateFeatureFlags(syncAccountId);
    return subscribeFeatureFlags(() => setFeatureRevision((value) => value + 1));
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
    const startedAt = performance.now();
    void window.orrbit.diagnostics.logStartup({
      process: "renderer",
      stage: "loading_workspaces",
      outcome: "started",
      durationMs: 0,
    });
    void loadWorkspaces().then(() =>
      window.orrbit.diagnostics.logStartup({
        process: "renderer",
        stage: "loading_workspaces",
        outcome: useChatStore.getState().error ? "failed" : "succeeded",
        durationMs: performance.now() - startedAt,
        errorCategory: useChatStore.getState().error ? "WORKSPACE_LOAD_FAILED" : undefined,
      }),
    );
    const detachChannel = attachChannelRealtime();
    const detachConversation = attachConversationRealtime();
    return () => {
      detachChannel();
      detachConversation();
    };
  }, [loadWorkspaces, attachChannelRealtime, attachConversationRealtime]);

  useEffect(() => {
    void setConversationWorkspace(activeWorkspaceId);
  }, [activeWorkspaceId, setConversationWorkspace]);

  useEffect(() => {
    if (activeChannelId && !activeSelection && activeView === "workspace") {
      selectUiChannel(activeChannelId);
    }
  }, [activeChannelId, activeSelection, activeView, selectUiChannel]);

  const activeWorkspace = workspaces.find((w) => w.id === activeWorkspaceId);
  const conversationsEnabled = activeWorkspace?.conversationsEnabled ?? true;
  const activeThreadId = useThreadStore((s) => s.activeThreadId);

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

  if (loadingWorkspaces && workspaces.length === 0) {
    return <CenteredSpinner label="Loading your workspaces..." />;
  }

  if (!loadingWorkspaces && workspaces.length === 0 && !homeView) {
    return (
      <div className="relative flex h-full min-w-[860px] w-full overflow-hidden bg-bg">
        <WorkspaceRail />
        <div className="flex min-w-0 flex-1 flex-col items-center justify-center gap-4 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-lg border border-brand/30 bg-brand/10 text-brand">
            <Icon name="spark" size={22} />
          </div>
          <div>
            <h1 className="text-lg font-semibold text-content">Welcome to Orrbit</h1>
            <p className="mt-1 text-sm text-content-muted">
              {chatError
                ? `We couldn't load your workspaces: ${chatError}`
                : "You're not part of any workspace yet. Create one to get started."}
            </p>
          </div>
          <Button onClick={() => setCreateOpen(true)}>Create a workspace</Button>
          <CreateWorkspaceModal open={createOpen} onClose={() => setCreateOpen(false)} />
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex h-full min-w-[860px] w-full overflow-hidden bg-bg">
      {backendTemporarilyUnavailable && (
        <div
          role="alert"
          className="fixed inset-x-0 top-0 z-[101] border-b border-danger/40 bg-bg-panel px-4 py-2 text-center text-sm text-content shadow-md"
        >
          This instance has temporarily paused normal client operations. Drafts and queued messages
          remain on this device and will retry after compatibility is restored.
        </div>
      )}
      <WorkspaceRail />
      {!homeView && !operationsDeskCollapsed && <NavigationSidebar />}
      {homeView ? (
        <HomeView />
      ) : dmView ? (
        <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="app-no-drag flex shrink-0 items-center gap-3 border-b border-border bg-bg-panel px-3 py-2">
            {operationsDeskCollapsed && <LayoutPanelControls />}
            <div className="min-w-0 flex-1">
              <GlobalSearchBar />
            </div>
            <TopBarActions />
          </div>
          <ConnectionBanner />
          <DmShell />
        </div>
      ) : (
        <>
          {conversationsEnabled && <ConversationList />}
          <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
            <div className="app-no-drag flex shrink-0 items-center gap-3 border-b border-border bg-bg-panel px-3 py-2">
              {operationsDeskCollapsed && activeSelection?.kind !== "channel" && (
                <LayoutPanelControls />
              )}
              <div className="min-w-0 flex-1">
                <GlobalSearchBar />
              </div>
              <TopBarActions />
            </div>
            <ConnectionBanner />
            {collapsed && conversationsEnabled && activeSelection?.kind !== "channel" && (
              <div className="absolute left-0 top-2 z-20">
                <CollapsiblePanelToggle
                  collapsed={collapsed}
                  onToggle={() => void toggleConversationsPanel()}
                  className="ml-2 bg-bg-panel shadow-md"
                />
              </div>
            )}
            <ConversationView />
          </div>
          {activeSelection?.kind === "channel" ? (
            activeThreadId ? (
              <ThreadPanel />
            ) : (
              <WorkspaceMembersPanel />
            )
          ) : (
            <RightContextPanel />
          )}
        </>
      )}
      {(chatError || conversationError || dmError) && (
        <div className="pointer-events-none absolute bottom-3 left-[566px] right-3 z-40 flex justify-center">
          <div className="max-w-xl rounded-md border border-danger/30 bg-danger-muted px-3 py-2 text-[11px] text-danger-fg shadow-theme">
            {chatError ?? conversationError ?? dmError}
          </div>
        </div>
      )}
      <ContextMenuRoot />
      <IncomingCallHost />
      <VoiceControlPanel />
      <AccessibilityAnnouncer />
      <LayoutOverlays />
      <ToastHost />
    </div>
  );
}
