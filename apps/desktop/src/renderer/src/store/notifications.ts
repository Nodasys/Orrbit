import { create } from "zustand";
import {
  SOCKET_EVENTS,
  formatImportantBadgeCount,
  type NotificationDTO,
  type UnreadSummaryDTO,
} from "@orrbit/shared";
import { api } from "../lib/api.js";
import { socketManager } from "../lib/socket.js";
import { useChatStore } from "./chat.js";
import { useDmStore } from "./dm.js";
import { useSettingsStore } from "./settings.js";
import { useUiStore } from "./ui.js";
import { useMessageUiStore } from "./messageUi.js";
import { useUserProfileStore } from "./userProfile.js";

const emptySummary = (): UnreadSummaryDTO => ({
  global: { hasUnread: false, importantCount: 0 },
  workspaces: {},
  channels: {},
  conversations: {},
  dmConversations: {},
  importantUnreadCount: 0,
  notificationUnreadCount: 0,
});

interface NotificationState {
  items: NotificationDTO[];
  nextCursor: string | null;
  summary: UnreadSummaryDTO;
  loading: boolean;
  panelOpen: boolean;
  error: string | null;
  hydrate: () => () => void;
  refreshSummary: () => Promise<void>;
  loadNotifications: (reset?: boolean) => Promise<void>;
  setPanelOpen: (open: boolean) => void;
  markRead: (notificationIds?: string[]) => Promise<void>;
  markAllRead: () => Promise<void>;
  dismiss: (notificationId: string) => Promise<void>;
  openNotification: (notification: NotificationDTO) => Promise<void>;
  markActiveChannelRead: () => Promise<void>;
}

function localizeNotification(
  notification: NotificationDTO,
  privacy: "preview" | "sender" | "generic",
): { title: string; body: string } {
  const typeLabel = notification.type.replaceAll("_", " ").toLowerCase();
  if (privacy === "generic") {
    return { title: "Orrbit", body: "You have a new notification" };
  }
  return {
    title: "Orrbit",
    body: privacy === "preview" && notification.preview
      ? `${typeLabel}: ${notification.preview}`
      : `New ${typeLabel}`,
  };
}

function shouldSuppressDesktop(notification: NotificationDTO): boolean {
  const pauseUntil = useSettingsStore.getState().machine?.notificationPauseUntil;
  const paused =
    pauseUntil === "indefinite" ||
    Boolean(
      pauseUntil &&
        Number.isFinite(Date.parse(pauseUntil)) &&
        Date.parse(pauseUntil) > Date.now(),
    );
  if (paused) {
    const preferences = useSettingsStore.getState().notifications;
    const allowedPriority =
      notification.priority === "urgent" ||
      (notification.countsAsImportant &&
        preferences?.suppressMentionsWhileMuted === false);
    if (!allowedPriority) return true;
  }
  const chat = useChatStore.getState();
  const focused = document.hasFocus();
  if (!focused) return false;
  if (
    notification.channelId &&
    notification.channelId === chat.activeChannelId &&
    focused
  ) {
    return true;
  }
  return false;
}

export const useNotificationStore = create<NotificationState>((set, get) => ({
  items: [],
  nextCursor: null,
  summary: emptySummary(),
  loading: false,
  panelOpen: false,
  error: null,

  hydrate() {
    const detach = socketManager.bindSocket("notifications", (socket, generation) => {
      const active = () => generation === socketManager.currentGeneration;

      const onCreated = (
        notification: NotificationDTO & { desktop?: boolean; sound?: boolean },
      ) => {
        if (!active()) return;
        set((state) => ({
          items: [notification, ...state.items.filter((item) => item.id !== notification.id)],
        }));
        void get().refreshSummary();

        if (notification.desktop && !shouldSuppressDesktop(notification)) {
          const machine = useSettingsStore.getState().machine;
          const masterOn = machine?.masterSoundEnabled !== false;
          const { title, body } = localizeNotification(
            notification,
            machine?.notificationPrivacy ?? "preview",
          );
          void window.orrbit.notifications?.showDesktop({
            title,
            body,
            notificationId: notification.id,
            silent: !notification.sound || !masterOn,
          });
          void window.orrbit.desktop.requestAttention({
            important: notification.countsAsImportant,
            muted: false,
          });
        }
      };

      const onUnread = (summary: UnreadSummaryDTO) => {
        if (!active()) return;
        set({ summary });
      };

      const onRead = (payload: { notificationIds: string[] }) => {
        if (!active()) return;
        const ids = new Set(payload.notificationIds);
        set((state) => ({
          items: state.items.map((item) =>
            ids.has(item.id) ? { ...item, readAt: item.readAt ?? new Date().toISOString() } : item,
          ),
        }));
        void get().refreshSummary();
      };

      const onDismissed = (payload: { notificationId: string }) => {
        if (!active()) return;
        set((state) => ({
          items: state.items.filter((item) => item.id !== payload.notificationId),
        }));
        void get().refreshSummary();
      };

      const onRelationshipUpdated = () => {
        if (!active()) return;
        void get().loadNotifications(true);
        void get().refreshSummary();
      };

      socket.on(SOCKET_EVENTS.NOTIFICATION_CREATED, onCreated);
      socket.on(SOCKET_EVENTS.UNREAD_STATE_UPDATED, onUnread);
      socket.on(SOCKET_EVENTS.NOTIFICATION_READ, onRead);
      socket.on(SOCKET_EVENTS.NOTIFICATION_DISMISSED, onDismissed);
      socket.on(SOCKET_EVENTS.DM_RELATIONSHIP_UPDATED, onRelationshipUpdated);

      return () => {
        socket.off(SOCKET_EVENTS.NOTIFICATION_CREATED, onCreated);
        socket.off(SOCKET_EVENTS.UNREAD_STATE_UPDATED, onUnread);
        socket.off(SOCKET_EVENTS.NOTIFICATION_READ, onRead);
        socket.off(SOCKET_EVENTS.NOTIFICATION_DISMISSED, onDismissed);
        socket.off(SOCKET_EVENTS.DM_RELATIONSHIP_UPDATED, onRelationshipUpdated);
      };
    });

    const unsubClick = window.orrbit.notifications?.onClick((payload) => {
      const item = get().items.find((notification) => notification.id === payload.notificationId);
      if (item) void get().openNotification(item);
      else void get().loadNotifications(true).then(() => {
        const found = get().items.find((notification) => notification.id === payload.notificationId);
        if (found) void get().openNotification(found);
      });
    });

    void get().refreshSummary();
    void get().loadNotifications(true);

    return () => {
      detach();
      unsubClick?.();
    };
  },

  async refreshSummary() {
    try {
      const summary = await api.getUnreadSummary();
      set({ summary });
    } catch {
      /* keep last known */
    }
  },

  async loadNotifications(reset = false) {
    set({ loading: true, error: null });
    try {
      const cursor = reset ? undefined : get().nextCursor ?? undefined;
      const page = await api.listNotifications({
        cursor: reset ? undefined : cursor,
        limit: 25,
        tab: "all",
      });
      set((state) => ({
        loading: false,
        items: reset ? page.notifications : [...state.items, ...page.notifications],
        nextCursor: page.nextCursor,
      }));
    } catch (error) {
      set({
        loading: false,
        error: error instanceof Error ? error.message : "Failed to load notifications",
      });
    }
  },

  setPanelOpen(open) {
    set({ panelOpen: open });
    if (open) void get().loadNotifications(true);
  },

  async markRead(notificationIds) {
    const summary = await api.markNotificationsRead(
      notificationIds ? { notificationIds } : { all: true },
    );
    set((state) => ({
      summary,
      items: state.items.map((item) =>
        !notificationIds || notificationIds.includes(item.id)
          ? { ...item, readAt: item.readAt ?? new Date().toISOString() }
          : item,
      ),
    }));
  },

  async markAllRead() {
    const summary = await api.markAllNotificationsRead();
    set((state) => ({
      summary,
      items: state.items.map((item) => ({
        ...item,
        readAt: item.readAt ?? new Date().toISOString(),
      })),
    }));
  },

  async dismiss(notificationId) {
    await api.dismissNotification(notificationId);
    set((state) => ({
      items: state.items.filter((item) => item.id !== notificationId),
    }));
    await get().refreshSummary();
  },

  async openNotification(notification) {
    set({ panelOpen: false });
    const contactUserId =
      typeof notification.metadata?.fromUserId === "string"
        ? notification.metadata.fromUserId
        : notification.actorUserId;
    if (
      contactUserId &&
      (notification.type === "DM_CONTACT_REQUEST" ||
        notification.type === "DM_CONTACT_ACCEPTED")
    ) {
      useUserProfileStore.getState().openFullProfile(contactUserId);
      if (!notification.readAt) await get().markRead([notification.id]);
      return;
    }
    const dmConversationId =
      typeof notification.metadata?.dmConversationId === "string"
        ? notification.metadata.dmConversationId
        : null;

    if (dmConversationId) {
      useUiStore.getState().selectDm(dmConversationId);
      await useDmStore.getState().openConversation(dmConversationId);
      if (notification.messageId) {
        window.setTimeout(() => {
          document
            .querySelector(`[data-message-id="${notification.messageId}"]`)
            ?.scrollIntoView({ behavior: "smooth", block: "center" });
        }, 120);
      }
      if (!notification.readAt) {
        await get().markRead([notification.id]);
      }
      return;
    }

    if (notification.workspaceId) {
      await useChatStore.getState().selectWorkspace(notification.workspaceId);
    }
    if (notification.channelId) {
      useUiStore.getState().selectChannel(notification.channelId);
      await useChatStore.getState().selectChannel(notification.channelId);
    }
    if (notification.messageId) {
      useMessageUiStore.getState().setHighlightMessageId(notification.messageId);
      window.setTimeout(() => {
        document
          .querySelector(`[data-message-id="${notification.messageId}"]`)
          ?.scrollIntoView({ behavior: "smooth", block: "center" });
        window.setTimeout(
          () => useMessageUiStore.getState().setHighlightMessageId(null),
          1800,
        );
      }, 120);
    }
    if (!notification.readAt) {
      await get().markRead([notification.id]);
    }
  },

  async markActiveChannelRead() {
    const channelId = useChatStore.getState().activeChannelId;
    if (!channelId) return;
    const messages = useChatStore.getState().messagesByChannel[channelId] ?? [];
    const last = messages[messages.length - 1];
    const summary = await api.markChannelRead(channelId, last?.id);
    set({ summary });
  },
}));

export function importantBadgeLabel(summary: UnreadSummaryDTO): string | null {
  return formatImportantBadgeCount(summary.global.importantCount);
}
