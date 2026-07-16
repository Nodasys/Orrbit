import { create } from "zustand";
import type { MessageDTO, ThreadSummaryUpdateDTO } from "@orrbit/shared";
import { api } from "../lib/api.js";
import { socketManager } from "../lib/socket.js";

interface ThreadState {
  activeThreadId: string | null;
  rootMessage: MessageDTO | null;
  repliesByThread: Record<string, MessageDTO[]>;
  loadingThread: boolean;
  loadingReplies: boolean;
  sendingReply: boolean;
  error: string | null;

  openThread: (threadRootMessageId: string) => Promise<void>;
  closeThread: () => void;
  loadThreadReplies: (threadRootMessageId: string) => Promise<void>;
  sendThreadReply: (
    channelId: string,
    threadRootMessageId: string,
    input: { content: string; mentionedUserIds?: string[]; mentionedChannelIds?: string[] },
  ) => void;
  upsertThreadReply: (threadRootMessageId: string, message: MessageDTO) => void;
  applyThreadSummary: (update: ThreadSummaryUpdateDTO) => void;
  restoreSubscriptions: () => void;
  updateMessageReactions: (
    messageId: string,
    reactions: MessageDTO["reactions"],
    channelId: string,
    threadRootMessageId?: string | null,
  ) => void;
}

export const useThreadStore = create<ThreadState>((set, get) => ({
  activeThreadId: null,
  rootMessage: null,
  repliesByThread: {},
  loadingThread: false,
  loadingReplies: false,
  sendingReply: false,
  error: null,

  async openThread(threadRootMessageId) {
    set({ activeThreadId: threadRootMessageId, loadingThread: true, error: null });
    socketManager.joinThread(threadRootMessageId);
    try {
      const [{ message }, page] = await Promise.all([
        api.getThreadRootMessage(threadRootMessageId),
        api.listThreadReplies(threadRootMessageId),
      ]);
      set({
        rootMessage: message,
        repliesByThread: { ...get().repliesByThread, [threadRootMessageId]: page.messages },
        loadingThread: false,
        loadingReplies: false,
      });
    } catch (err) {
      set({
        loadingThread: false,
        error: err instanceof Error ? err.message : "Failed to load thread",
      });
    }
  },

  closeThread() {
    const active = get().activeThreadId;
    if (active) socketManager.leaveThread(active);
    set({ activeThreadId: null, rootMessage: null, error: null });
  },

  restoreSubscriptions() {
    const active = get().activeThreadId;
    if (active) socketManager.joinThread(active);
  },

  async loadThreadReplies(threadRootMessageId) {
    set({ loadingReplies: true });
    try {
      const page = await api.listThreadReplies(threadRootMessageId);
      set((state) => ({
        loadingReplies: false,
        repliesByThread: { ...state.repliesByThread, [threadRootMessageId]: page.messages },
      }));
    } catch (err) {
      set({
        loadingReplies: false,
        error: err instanceof Error ? err.message : "Failed to load replies",
      });
    }
  },

  sendThreadReply(channelId, threadRootMessageId, input) {
    set({ sendingReply: true, error: null });
    const tempId = `thread-temp-${crypto.randomUUID()}`;
    const optimistic: MessageDTO = {
      id: tempId,
      clientTempId: tempId,
      channelId,
      parentId: threadRootMessageId,
      replyToMessageId: null,
      replyTo: null,
      quotations: [],
      forward: null,
      type: "text",
      content: input.content,
      author: {
        id: "me",
        displayName: "You",
        avatarUrl: null,
      },
      isEdited: false,
      revisionCount: 0,
      mentions: [],
      channelReferences: [],
      reactions: [],
      attachments: [],
      thread: null,
      deliveryState: "sending",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    get().upsertThreadReply(threadRootMessageId, optimistic);

    socketManager.sendThreadReply(channelId, threadRootMessageId, input, (response) => {
      set({ sendingReply: false });
      if (response?.ok && response.message) {
        const persisted = response.message as MessageDTO;
        set((state) => {
          const existing = state.repliesByThread[threadRootMessageId] ?? [];
          const filtered = existing.filter(
            (item) => item.clientTempId !== tempId && item.id !== persisted.id,
          );
          return {
            repliesByThread: {
              ...state.repliesByThread,
              [threadRootMessageId]: [...filtered, { ...persisted, deliveryState: "sent" }],
            },
          };
        });
        return;
      }
      set((state) => ({
        repliesByThread: {
          ...state.repliesByThread,
          [threadRootMessageId]: (state.repliesByThread[threadRootMessageId] ?? []).map((item) =>
            item.clientTempId === tempId ? { ...item, deliveryState: "failed" } : item,
          ),
        },
        error: "Failed to send reply",
      }));
    });
  },

  upsertThreadReply(threadRootMessageId, message) {
    set((state) => {
      const existing = state.repliesByThread[threadRootMessageId] ?? [];
      if (existing.some((item) => item.id === message.id)) {
        return {
          repliesByThread: {
            ...state.repliesByThread,
            [threadRootMessageId]: existing.map((item) =>
              item.id === message.id ? message : item,
            ),
          },
        };
      }
      return {
        repliesByThread: {
          ...state.repliesByThread,
          [threadRootMessageId]: [...existing, message],
        },
      };
    });
  },

  applyThreadSummary(update) {
    import("./chat.js").then(({ useChatStore }) => {
      useChatStore.setState((state) => {
        const channelMessages = state.messagesByChannel[update.channelId];
        if (!channelMessages) return state;
        return {
          messagesByChannel: {
            ...state.messagesByChannel,
            [update.channelId]: channelMessages.map((message) =>
              message.id === update.threadRootMessageId
                ? {
                    ...message,
                    thread: {
                      replyCount: update.replyCount,
                      lastReplyAt: update.lastReplyAt,
                      unreadCount: message.thread?.unreadCount ?? 0,
                      participants: update.participants,
                    },
                  }
                : message,
            ),
          },
        };
      });
    });
    const active = get().activeThreadId;
    if (active === update.threadRootMessageId && get().rootMessage) {
      set({
        rootMessage: {
          ...get().rootMessage!,
          thread: {
            replyCount: update.replyCount,
            lastReplyAt: update.lastReplyAt,
            unreadCount: 0,
            participants: update.participants,
          },
        },
      });
    }
  },

  updateMessageReactions(messageId, reactions, channelId, threadRootMessageId) {
    const patch = (messages: MessageDTO[]) =>
      messages.map((message) => (message.id === messageId ? { ...message, reactions } : message));

    import("./chat.js").then(({ useChatStore }) => {
      useChatStore.setState((state) => {
        const channelMessages = state.messagesByChannel[channelId];
        if (!channelMessages) return state;
        return {
          messagesByChannel: {
            ...state.messagesByChannel,
            [channelId]: patch(channelMessages),
          },
        };
      });
    });

    if (threadRootMessageId) {
      set((state) => {
        const replies = state.repliesByThread[threadRootMessageId];
        if (!replies) return state;
        return {
          repliesByThread: {
            ...state.repliesByThread,
            [threadRootMessageId]: patch(replies),
          },
        };
      });
      if (get().rootMessage?.id === messageId) {
        set({ rootMessage: { ...get().rootMessage!, reactions } });
      }
    }
  },
}));
