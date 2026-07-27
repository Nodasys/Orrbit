import { useEffect } from "react";
import { useAuthStore } from "../store/auth.js";
import { useChatStore } from "../store/chat.js";
import { useConnectionStore } from "../store/connection.js";
import { useDmStore } from "../store/dm.js";
import { useNotificationStore } from "../store/notifications.js";
import { usePresenceStore } from "../store/presence.js";
import { useSettingsStore } from "../store/settings.js";
import { useUiStore } from "../store/ui.js";

export function useDesktopIntegration(): void {
  const authStatus = useAuthStore((s) => s.status);
  const connection = useConnectionStore((s) => s.phase);
  const socketConnected = useConnectionStore((s) => s.socketConnected);
  const summary = useNotificationStore((s) => s.summary);
  const notificationSettings = useSettingsStore((s) => s.notifications);
  const presence = usePresenceStore((s) => s.manualStatus);
  const dmConversations = useDmStore((s) => s.conversations);
  const channels = useChatStore((s) => s.channels);

  useEffect(() => {
    if (authStatus === "authenticated" && !usePresenceStore.getState().loaded) {
      void usePresenceStore.getState().load();
    }
  }, [authStatus]);

  useEffect(() => {
    const recent = [
      ...dmConversations.map((item) => ({
        id: item.id,
        kind: "dm" as const,
        label:
          item.name ??
          item.peer?.nickname ??
          item.peer?.displayName ??
          item.peer?.username ??
          "Direct message",
        unreadCount: item.unreadCount,
        updatedAt: item.lastMessageAt ?? item.updatedAt,
      })),
      ...channels.map((item) => ({
        id: item.id,
        kind: "channel" as const,
        label: `#${item.name}`,
        unreadCount: summary.channels[item.id]?.importantCount ?? 0,
        updatedAt: item.updatedAt,
      })),
    ]
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, 5);

    void window.orrbit.desktop.setState({
      authenticated: authStatus === "authenticated",
      connection: socketConnected
        ? "connected"
        : connection === "reconnecting" ||
            connection === "initializing" ||
            connection === "authenticating" ||
            connection === "synchronizing"
          ? "connecting"
          : "disconnected",
      unreadCount: summary.notificationUnreadCount,
      hasUnread: summary.global.hasUnread,
      showTaskbarBadge: notificationSettings?.showTaskbarBadge ?? true,
      presence,
      locked: false,
      recent,
    });
  }, [
    authStatus,
    channels,
    connection,
    dmConversations,
    notificationSettings?.showTaskbarBadge,
    presence,
    socketConnected,
    summary,
  ]);

  useEffect(
    () =>
      window.orrbit.desktop.onAction((action) => {
        if (action.type === "open-settings") {
          useUiStore.getState().openSettings("application.windows");
          return;
        }
        if (action.type === "open-unread") {
          if (useAuthStore.getState().status === "authenticated") {
            useUiStore.getState().closeSettings();
            useNotificationStore.getState().setPanelOpen(true);
          }
          return;
        }
        if (action.type === "new-message") {
          if (useAuthStore.getState().status === "authenticated") {
            useUiStore.getState().selectDm(null);
            useUiStore.getState().setDmSearchOpen(true);
          }
          return;
        }
        if (action.type === "open-recent") {
          if (useAuthStore.getState().status !== "authenticated") return;
          if (action.kind === "dm") {
            void useDmStore.getState().openConversation(action.id);
          } else {
            useUiStore.getState().selectChannel(action.id);
            void useChatStore.getState().selectChannel(action.id);
          }
          return;
        }
        if (action.type === "set-presence") {
          if (useAuthStore.getState().status === "authenticated") {
            void usePresenceStore.getState().setStatus(action.status);
          }
          return;
        }
        if (action.type === "check-updates") {
          void window.orrbit.updates?.check();
        }
      }),
    [],
  );
}
