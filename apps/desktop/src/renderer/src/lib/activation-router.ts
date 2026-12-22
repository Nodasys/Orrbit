import type { DeepLinkCommand, DeepLinkPayload } from "../../../preload/bridge-types.js";
import { useAuthStore } from "../store/auth.js";
import { useChatStore } from "../store/chat.js";
import { useConversationStore } from "../store/conversations.js";
import { useMessageUiStore } from "../store/messageUi.js";
import { useNotificationStore } from "../store/notifications.js";
import { useStartupStore } from "../store/startup.js";
import { useToastStore } from "../store/toast.js";
import { useUiStore } from "../store/ui.js";
import { useUserProfileStore } from "../store/userProfile.js";

const PENDING_TTL_MS = 10 * 60 * 1_000;
let pending: { command: DeepLinkCommand; expiresAt: number } | null = null;

function fail(message = "That Orrbit destination is unavailable or you do not have access.") {
  useToastStore.getState().push(message, "error");
  useUiStore.getState().clearSelection();
}

export async function routeDeepLinkCommand(command: DeepLinkCommand): Promise<void> {
  try {
    switch (command.type) {
      case "open":
        useUiStore.getState().closeSettings();
        return;
      case "open-settings":
        useUiStore
          .getState()
          .openSettings(
            command.section === "notifications"
              ? "application.notifications"
              : command.section === "ideas"
                ? "help.featureRequests"
                : command.section === "reports"
                  ? "help.report"
                  : undefined,
          );
        return;
      case "open-unread":
        useNotificationStore.getState().setPanelOpen(true);
        return;
      case "open-user":
        useUserProfileStore.getState().openFullProfile(command.userId);
        return;
      case "join-invite":
        useStartupStore.getState().handleDeepLink({
          action: "invitation",
          token: command.inviteCode,
          ...(command.instanceBaseUrl ? { instanceBaseUrl: command.instanceBaseUrl } : {}),
        });
        return;
      case "open-workspace":
        if (!useChatStore.getState().workspaces.some((item) => item.id === command.workspaceId)) {
          await useChatStore.getState().loadWorkspaces();
        }
        if (!useChatStore.getState().workspaces.some((item) => item.id === command.workspaceId)) {
          fail();
          return;
        }
        await useChatStore.getState().selectWorkspace(command.workspaceId);
        return;
      case "open-channel":
      case "open-message":
        await useChatStore.getState().selectWorkspace(command.workspaceId);
        if (!useChatStore.getState().channels.some((item) => item.id === command.channelId)) {
          fail();
          return;
        }
        await useChatStore.getState().selectChannel(command.channelId);
        if (useChatStore.getState().activeChannelId !== command.channelId) {
          fail();
          return;
        }
        useUiStore.getState().selectChannel(command.channelId);
        if (command.type === "open-message") {
          await useChatStore.getState().jumpToMessage(command.channelId, command.messageId);
          useMessageUiStore.getState().setHighlightMessageId(command.messageId);
          window.setTimeout(() => {
            const element = document.querySelector(`[data-message-id="${command.messageId}"]`);
            if (!element) {
              fail("That message is no longer available.");
              return;
            }
            element.scrollIntoView({ behavior: "smooth", block: "center" });
            window.setTimeout(
              () => useMessageUiStore.getState().setHighlightMessageId(null),
              1_800,
            );
          }, 150);
        }
        return;
      case "open-conversation":
        useUiStore.getState().selectConversation(command.conversationId);
        await useConversationStore.getState().selectConversation(command.conversationId);
        if (useConversationStore.getState().selectedConversation?.id !== command.conversationId) {
          fail();
        }
        return;
      case "open-dm":
        useUiStore.getState().selectDm(command.conversationId);
        const { useDmStore } = await import("../store/dm.js");
        await useDmStore.getState().openConversation(command.conversationId);
        if (useDmStore.getState().activeDetail?.id !== command.conversationId) {
          fail();
          return;
        }
        if (command.messageId) {
          await useDmStore.getState().jumpToMessage(command.conversationId, command.messageId);
          window.setTimeout(() => {
            const element = document.querySelector(`[data-message-id="${command.messageId}"]`);
            if (!element) {
              fail("That direct message is no longer available.");
              return;
            }
            element.scrollIntoView({ behavior: "smooth", block: "center" });
          }, 150);
        }
        window.setTimeout(() => {
          const composer = document.querySelector(
            "textarea[placeholder]",
          ) as HTMLTextAreaElement | null;
          composer?.focus();
        }, 180);
        return;
    }
  } catch {
    fail();
  }
}

export function handleActivation(payload: DeepLinkPayload): void {
  if ("action" in payload) {
    useStartupStore.getState().handleDeepLink(payload);
    return;
  }
  if (payload.type === "join-invite") {
    void routeDeepLinkCommand(payload);
    return;
  }
  if (useAuthStore.getState().status !== "authenticated") {
    pending = { command: payload, expiresAt: Date.now() + PENDING_TTL_MS };
    useStartupStore.getState().openLogin();
    return;
  }
  void routeDeepLinkCommand(payload);
}

export function flushPendingActivation(): void {
  if (!pending) return;
  const item = pending;
  pending = null;
  if (item.expiresAt > Date.now()) void routeDeepLinkCommand(item.command);
}
