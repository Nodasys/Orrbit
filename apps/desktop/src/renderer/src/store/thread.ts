import type { MessageDTO, ThreadSummaryUpdateDTO } from "@orrbit/shared";
import { create } from "zustand";
import { api } from "../lib/api.js";
import { type OutboxEvent, outbox } from "../lib/outbox.js";
import { socketManager } from "../lib/socket.js";
import { useAuthStore } from "./auth.js";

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
    input: {
      content: string;
      mentionedUserIds?: string[];
      mentionedChannelIds?: string[];
      attachmentIds?: string[];
      localAttachmentIds?: string[];
      attachmentSpoilers?: boolean[];
      captions?: Array<string | null>;
      temporary?: import("@orrbit/shared").TemporaryPolicyInput;
    },
  ) => void;
  applyOutboxEvent: (event: OutboxEvent) => void;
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
    const user = useAuthStore.getState().user;
    if (!user) {
      set({ sendingReply: false, error: "Not signed in" });
      return;
    }
    set({ sendingReply: true, error: null });
    const tempId = `temp-${crypto.randomUUID()}`;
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
        id: user.id,
        displayName: user.displayName ?? user.email,
        avatarUrl: user.avatarUrl ?? null,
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
    void outbox
      .enqueue({
        clientMessageId: tempId,
        kind: "channel",
        targetId: channelId,
        payload: { ...input, parentId: threadRootMessageId },
        createdAt: optimistic.createdAt,
      })
      .catch(() => {
        set((state) => ({
          sendingReply: false,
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

  applyOutboxEvent(event) {
    const user = useAuthStore.getState().user;
    if (!user) return;
    if (event.type === "sent" && event.record.kind === "channel" && event.record.payload.parentId) {
      const persisted = event.message as MessageDTO;
      const rootId = event.record.payload.parentId;
      set((state) => ({
        sendingReply: false,
        repliesByThread: {
          ...state.repliesByThread,
          [rootId]: [
            ...(state.repliesByThread[rootId] ?? []).filter(
              (item) =>
                item.clientTempId !== event.record.clientMessageId && item.id !== persisted.id,
            ),
            { ...persisted, deliveryState: "sent" },
          ],
        },
      }));
      void window.orrbit.offline.deleteDraft(
        event.record.accountId,
        `channel:${event.record.targetId}:${rootId}`,
      );
      void api
        .putChannelDraft(event.record.targetId, {
          draftKey: rootId,
          content: "",
        })
        .catch(() => undefined);
      return;
    }
    const records =
      event.type === "hydrated"
        ? event.records.filter((record) => record.kind === "channel" && record.payload.parentId)
        : event.type === "changed" &&
            event.record.kind === "channel" &&
            event.record.payload.parentId
          ? [event.record]
          : [];
    for (const record of records) {
      const rootId = record.payload.parentId!;
      set((state) => {
        const existing = state.repliesByThread[rootId] ?? [];
        if (record.state === "cancelled") {
          return {
            sendingReply: false,
            repliesByThread: {
              ...state.repliesByThread,
              [rootId]: existing.filter((item) => item.clientTempId !== record.clientMessageId),
            },
          };
        }
        const previous = existing.find((item) => item.clientTempId === record.clientMessageId);
        const optimistic: MessageDTO = {
          id: record.clientMessageId,
          clientTempId: record.clientMessageId,
          clientMessageId: record.clientMessageId,
          channelId: record.targetId,
          parentId: rootId,
          replyToMessageId: record.payload.replyToMessageId ?? null,
          replyTo: previous?.replyTo ?? null,
          quotations: previous?.quotations ?? [],
          forward: null,
          type: "text",
          content: record.payload.content,
          author: {
            id: user.id,
            displayName: user.displayName ?? user.email,
            avatarUrl: user.avatarUrl ?? null,
          },
          isEdited: record.updatedAt !== record.createdAt,
          revisionCount: 0,
          mentions: [],
          channelReferences: [],
          linkPreviews: [],
          reactions: [],
          attachments: previous?.attachments ?? [],
          thread: null,
          deliveryState: record.state === "failed" ? "failed" : "sending",
          createdAt: record.createdAt,
          updatedAt: record.updatedAt,
        };
        return {
          sendingReply: record.state === "failed" ? false : state.sendingReply,
          repliesByThread: {
            ...state.repliesByThread,
            [rootId]: previous
              ? existing.map((item) =>
                  item.clientTempId === record.clientMessageId ? optimistic : item,
                )
              : [...existing, optimistic],
          },
        };
      });
    }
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
    void import("./chat.js").then(({ useChatStore }) => {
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

    void import("./chat.js").then(({ useChatStore }) => {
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
