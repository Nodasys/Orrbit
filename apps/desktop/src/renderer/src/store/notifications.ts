import {
  formatImportantBadgeCount,
  MENTION_NOTIFICATION_TYPES,
  type NotificationDTO,
  SOCKET_EVENTS,
  type UnreadSummaryDTO,
} from "@orrbit/shared";
import { create } from "zustand";
import type { DeepLinkCommand } from "../../../preload/bridge-types.js";
import { api } from "../lib/api.js";
import { nativeNotificationText } from "../lib/notification-presentation.js";
import type { NotificationFilterId } from "../lib/notification-ui.js";
import { socketManager } from "../lib/socket.js";
import { playSound } from "../lib/sound.js";
import { getUserFacingErrorMessage } from "../lib/user-facing-error.js";
import { getResourcePolicy } from "./app-activity.js";
import { useChatStore } from "./chat.js";
import { useDmStore } from "./dm.js";
import { useMessageUiStore } from "./messageUi.js";
import { useSettingsStore } from "./settings.js";
import { useUiStore } from "./ui.js";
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
  filter: NotificationFilterId;
  error: string | null;
  hydrate: () => () => void;
  refreshSummary: () => Promise<void>;
  loadNotifications: (reset?: boolean) => Promise<void>;
  setPanelOpen: (open: boolean) => void;
  setFilter: (filter: NotificationFilterId) => void;
  markRead: (notificationIds?: string[]) => Promise<void>;
  markAllRead: () => Promise<void>;
  dismiss: (notificationId: string) => Promise<void>;
  clearRead: () => Promise<void>;
  openNotification: (notification: NotificationDTO) => Promise<void>;
  markActiveChannelRead: () => Promise<void>;
  flushPendingActions: () => Promise<void>;
  reset: () => void;
}

const pendingReadIds = new Set<string>();
let pendingMarkAll = false;

function feedbackSection(notification: NotificationDTO): "help.featureRequests" | "help.report" {
  return notification.metadata?.feedbackKind === "idea" ? "help.featureRequests" : "help.report";
}

function commandForNotification(notification: NotificationDTO): DeepLinkCommand {
  if (notification.type === "FEEDBACK_UPDATED") {
    return {
      type: "open-settings",
      section: feedbackSection(notification) === "help.featureRequests" ? "ideas" : "reports",
    };
  }
  const dmConversationId =
    typeof notification.metadata?.dmConversationId === "string"
      ? notification.metadata.dmConversationId
      : null;
  if (dmConversationId) {
    return {
      type: "open-dm",
      conversationId: dmConversationId,
      ...(notification.messageId ? { messageId: notification.messageId } : {}),
    };
  }
  if (notification.workspaceId && notification.channelId && notification.messageId) {
    return {
      type: "open-message",
      workspaceId: notification.workspaceId,
      channelId: notification.channelId,
      messageId: notification.messageId,
    };
  }
  if (notification.workspaceId && notification.channelId) {
    return {
      type: "open-channel",
      workspaceId: notification.workspaceId,
      channelId: notification.channelId,
    };
  }
  if (notification.conversationId) {
    return {
      type: "open-conversation",
      conversationId: notification.conversationId,
    };
  }
  if (notification.actorUserId) {
    return { type: "open-user", userId: notification.actorUserId };
  }
  return { type: "open-unread" };
}

function shouldSuppressDesktop(notification: NotificationDTO): boolean {
  const pauseUntil = useSettingsStore.getState().machine?.notificationPauseUntil;
  const paused =
    pauseUntil === "indefinite" ||
    Boolean(
      pauseUntil && Number.isFinite(Date.parse(pauseUntil)) && Date.parse(pauseUntil) > Date.now(),
    );
  if (paused) {
    const preferences = useSettingsStore.getState().notifications;
    const allowedPriority =
      notification.priority === "urgent" ||
      (notification.countsAsImportant && preferences?.suppressMentionsWhileMuted === false);
    if (!allowedPriority) return true;
  }
  const chat = useChatStore.getState();
  const ui = useUiStore.getState();
  const focused = document.hasFocus();
  if (!focused) return false;
  if (notification.channelId && notification.channelId === chat.activeChannelId && focused) {
    return true;
  }
  const dmConversationId =
    typeof notification.metadata?.dmConversationId === "string"
      ? notification.metadata.dmConversationId
      : null;
  if (
    dmConversationId &&
    ui.activeView === "dm" &&
    ui.activeSelection?.kind === "dm" &&
    ui.activeSelection.id === dmConversationId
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
  filter: "all",
  error: null,

  hydrate() {
    const detach = socketManager.bindSocket("notifications", (socket, generation) => {
      const active = () => generation === socketManager.currentGeneration;

      const onCreated = (
        notification: NotificationDTO & { desktop?: boolean; sound?: boolean },
      ) => {
        if (!active()) return;
        if (notification.messageId || typeof notification.metadata?.dmConversationId === "string") {
          window.dispatchEvent(new Event("orrbit:new-message-notification"));
        }
        const dmConversationId =
          typeof notification.metadata?.dmConversationId === "string"
            ? notification.metadata.dmConversationId
            : null;
        if (dmConversationId && notification.messageId) {
          void useDmStore.getState().reconcileMessage(dmConversationId, notification.messageId);
        }
        set((state) => ({
          items: [notification, ...state.items.filter((item) => item.id !== notification.id)],
        }));
        void get().refreshSummary();

        if (notification.desktop && !shouldSuppressDesktop(notification)) {
          const machine = useSettingsStore.getState().machine;
          const masterOn = machine?.masterSoundEnabled !== false;
          const mention = (MENTION_NOTIFICATION_TYPES as readonly string[]).includes(
            notification.type,
          );
          const kindOn = mention
            ? machine?.mentionSoundEnabled !== false
            : machine?.messageSoundEnabled !== false;
          const { title, body } = nativeNotificationText(
            notification,
            machine?.notificationPrivacy ?? "preview",
            getResourcePolicy().screenLocked,
          );
          void window.orrbit.notifications?.showDesktop({
            title,
            body,
            notificationId: notification.id,
            command: commandForNotification(notification),
            conversationSecurityMode: notification.conversationSecurityMode,
            // Orrbit plays its own sound below, at its own volume.
            silent: true,
          });
          if (notification.sound && masterOn && kindOn) {
            playSound(
              (mention ? machine?.mentionSoundPreset : machine?.soundPreset) ?? "default",
              machine?.notificationVolume ?? 0.7,
            );
          }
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
      void import("../lib/activation-router.js").then(({ handleActivation }) =>
        handleActivation(payload.command),
      );
      void get()
        .markRead([payload.notificationId])
        .catch(() => undefined);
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
      const filter = get().filter;
      const cursor = reset ? undefined : (get().nextCursor ?? undefined);
      const page = await api.listNotifications({
        cursor: reset ? undefined : cursor,
        limit: 25,
        tab: filter === "unread" || filter === "all" ? "all" : filter,
        unreadOnly: filter === "unread" ? true : undefined,
      });
      set((state) => ({
        loading: false,
        items: reset ? page.notifications : [...state.items, ...page.notifications],
        nextCursor: page.nextCursor,
      }));
    } catch (error) {
      set({
        loading: false,
        error: getUserFacingErrorMessage(error, "generic"),
      });
    }
  },

  setPanelOpen(open) {
    set({ panelOpen: open });
    if (open) void get().loadNotifications(true);
  },

  setFilter(filter) {
    if (get().filter === filter) return;
    set({ filter, items: [], nextCursor: null });
    void get().loadNotifications(true);
  },

  async markRead(notificationIds) {
    const now = new Date().toISOString();
    set((state) => ({
      items: state.items.map((item) =>
        !notificationIds || notificationIds.includes(item.id)
          ? { ...item, readAt: item.readAt ?? now }
          : item,
      ),
    }));
    try {
      const summary = await api.markNotificationsRead(
        notificationIds ? { notificationIds } : { all: true },
      );
      set({ summary });
      notificationIds?.forEach((id) => pendingReadIds.delete(id));
      if (!notificationIds) pendingMarkAll = false;
    } catch {
      if (notificationIds) notificationIds.forEach((id) => pendingReadIds.add(id));
      else pendingMarkAll = true;
    }
  },

  async markAllRead() {
    const now = new Date().toISOString();
    set((state) => ({
      items: state.items.map((item) => ({
        ...item,
        readAt: item.readAt ?? now,
      })),
    }));
    try {
      const summary = await api.markAllNotificationsRead();
      pendingMarkAll = false;
      pendingReadIds.clear();
      set({ summary });
    } catch {
      pendingMarkAll = true;
    }
  },

  async dismiss(notificationId) {
    await api.dismissNotification(notificationId);
    set((state) => ({
      items: state.items.filter((item) => item.id !== notificationId),
    }));
    await get().refreshSummary();
  },

  async clearRead() {
    const cleared = await api.clearReadNotifications();
    if (cleared > 0) {
      set((state) => ({
        items: state.items.filter((item) => !item.readAt),
      }));
      await get().refreshSummary();
    }
  },

  async openNotification(notification) {
    set({ panelOpen: false });
    try {
      if (notification.type === "FEEDBACK_UPDATED") {
        useUiStore.getState().openSettings(feedbackSection(notification));
        if (!notification.readAt) await get().markRead([notification.id]);
        return;
      }
      const contactUserId =
        typeof notification.metadata?.fromUserId === "string"
          ? notification.metadata.fromUserId
          : notification.actorUserId;
      if (
        contactUserId &&
        (notification.type === "DM_CONTACT_REQUEST" || notification.type === "DM_CONTACT_ACCEPTED")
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
        const messageId = notification.messageId;
        useMessageUiStore.getState().setHighlightMessageId(messageId);
        if (notification.channelId) {
          // Loads the history around an older message instead of failing to find it.
          await useChatStore.getState().jumpToMessage(notification.channelId, messageId);
        } else {
          window.setTimeout(() => {
            document
              .querySelector(`[data-message-id="${messageId}"]`)
              ?.scrollIntoView({ behavior: "smooth", block: "center" });
          }, 120);
        }
        window.setTimeout(() => {
          if (useMessageUiStore.getState().highlightMessageId === messageId) {
            useMessageUiStore.getState().setHighlightMessageId(null);
          }
        }, 2200);
      }
      if (!notification.readAt) {
        await get().markRead([notification.id]);
      }
    } catch (error) {
      set({
        error: getUserFacingErrorMessage(error, "generic"),
        panelOpen: true,
      });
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

  async flushPendingActions() {
    if (pendingMarkAll) {
      await get().markAllRead();
      return;
    }
    const ids = [...pendingReadIds];
    if (ids.length > 0) await get().markRead(ids);
  },
  reset() {
    pendingReadIds.clear();
    pendingMarkAll = false;
    set({
      items: [],
      nextCursor: null,
      summary: emptySummary(),
      loading: false,
      panelOpen: false,
      filter: "all",
      error: null,
    });
  },
}));

export function importantBadgeLabel(summary: UnreadSummaryDTO): string | null {
  return formatImportantBadgeCount(summary.global.importantCount);
}
