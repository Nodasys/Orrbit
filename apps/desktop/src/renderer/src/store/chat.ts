import {
  type ChannelDTO,
  type CreateChannelInput,
  type DisplayPresenceStatus,
  LIMITS,
  type MessageDTO,
  type ReactionUpdatedDTO,
  resolveWorkspaceMemberName,
  SOCKET_EVENTS,
  type SyncEventDTO,
  type ThreadSummaryUpdateDTO,
  type TypingUpdateDTO,
  type WorkspaceDTO,
  type WorkspaceMemberDTO,
} from "@orrbit/shared";
import { create } from "zustand";
import { ApiError, api } from "../lib/api.js";
import {
  keepChannelMessage,
  latestKept,
  readCachedRows,
  writeCachedRows,
} from "../lib/local-cache.js";
import { type OutboxEvent, outbox } from "../lib/outbox.js";
import { forgetDropped, reconcileWithLatestPage } from "../lib/reconcile-page.js";
import { socketManager } from "../lib/socket.js";
import { getUserFacingErrorMessage } from "../lib/user-facing-error.js";
import { useAuthStore } from "./auth.js";
import { useVoiceStore } from "./voice.js";

export interface TypingUser {
  userId: string;
  displayName: string;
}

interface ChatState {
  workspaces: WorkspaceDTO[];
  activeWorkspaceId: string | null;
  channels: ChannelDTO[];
  activeChannelId: string | null;
  messagesByChannel: Record<string, MessageDTO[]>;
  hasMoreByChannel: Record<string, boolean>;
  /** Channels showing a page of history around a jumped-to message rather than the latest one. */
  historyWindowByChannel: Record<string, boolean>;
  presence: Record<string, DisplayPresenceStatus>;
  workspaceMembers: WorkspaceMemberDTO[];
  myWorkspaceMember: WorkspaceMemberDTO | null;
  loadingMembers: boolean;
  membersError: string | null;
  typingByChannel: Record<string, TypingUser[]>;
  quoteIdsByChannel: Record<string, string[]>;
  requestGenerationsByChannel: Record<string, number>;
  selectionMode: boolean;
  selectedMessageIds: string[];
  forwardMessageIds: string[] | null;
  pinnedPanelOpen: boolean;
  favoritesPanelOpen: boolean;

  loadingWorkspaces: boolean;
  loadingChannels: boolean;
  loadingMessages: boolean;
  loadingOlder: boolean;
  error: string | null;

  attachRealtime: () => () => void;
  loadWorkspaces: () => Promise<void>;
  /** Shows the workspaces (and the first one's channels) this computer kept. */
  showCachedWorkspaces: () => Promise<boolean>;
  selectWorkspace: (workspaceId: string) => Promise<void>;
  selectChannel: (channelId: string) => Promise<void>;
  loadWorkspaceMembers: (workspaceId: string) => Promise<void>;
  updateWorkspaceDetails: (
    workspaceId: string,
    input: import("@orrbit/shared").UpdateWorkspaceInput,
  ) => Promise<boolean>;
  updateWorkspaceFeatures: (
    workspaceId: string,
    input: import("@orrbit/shared").UpdateWorkspaceFeaturesInput,
  ) => Promise<boolean>;
  deleteWorkspaceById: (
    workspaceId: string,
    input: { password: string; confirmation: string },
  ) => Promise<boolean>;
  cancelWorkspaceDeletion: (workspaceId: string, password: string) => Promise<boolean>;
  updateChannelDetails: (
    channelId: string,
    input: import("@orrbit/shared").UpdateChannelInput,
  ) => Promise<boolean>;
  deleteChannelById: (channelId: string) => Promise<boolean>;
  updateMyWorkspaceProfile: (displayName: string | null) => Promise<boolean>;
  removeWorkspaceMember: (memberId: string) => Promise<boolean>;
  getMemberDisplayName: (userId: string, fallback: string) => string;
  loadOlderMessages: (channelId: string) => Promise<void>;
  sendMessage(
    channelId: string,
    input: {
      content: string;
      mentionedUserIds?: string[];
      mentionedChannelIds?: string[];
      replyToMessageId?: string | null;
      quotedMessageIds?: string[];
      attachmentIds?: string[];
      localAttachmentIds?: string[];
      attachmentSpoilers?: boolean[];
      captions?: Array<string | null>;
      temporary?: import("@orrbit/shared").TemporaryPolicyInput;
    },
  ): void;
  toggleReaction: (channelId: string, messageId: string, emoji: string) => Promise<void>;
  retryMessage: (channelId: string, clientTempId: string) => void;
  cancelPendingMessage: (clientTempId: string) => void;
  editQueuedMessage: (clientTempId: string, content: string) => void;
  applyOutboxEvent: (event: OutboxEvent) => void;
  sendGifMessage: (
    channelId: string,
    gif: import("@orrbit/shared").GifItemDTO,
    parentId?: string | null,
  ) => Promise<void>;
  syncMissedMessages: (channelId: string) => Promise<void>;
  restoreSubscriptions: () => Promise<void>;
  applySyncEvent: (event: SyncEventDTO | { type: "sync.snapshot" }) => Promise<void>;
  editMessage: (messageId: string, content: string) => Promise<void>;
  deleteMessage: (messageId: string) => Promise<void>;
  setQuoteTargets: (channelId: string, messageIds: string[]) => void;
  clearQuoteTargets: (channelId: string) => void;
  enterSelectionMode: (messageIds?: string[]) => void;
  exitSelectionMode: () => void;
  toggleSelectedMessage: (messageId: string) => void;
  openForwardPicker: (messageIds: string[]) => void;
  closeForwardPicker: () => void;
  forwardSelectedMessages: (destinationChannelIds: string[]) => Promise<void>;
  pinMessage: (messageId: string) => Promise<void>;
  unpinMessage: (messageId: string) => Promise<void>;
  saveMessage: (messageId: string) => Promise<void>;
  unsaveMessage: (messageId: string) => Promise<void>;
  setPinnedPanelOpen: (open: boolean) => void;
  setFavoritesPanelOpen: (open: boolean) => void;
  jumpToMessage: (channelId: string, messageId: string) => Promise<void>;
  /** Back to the newest messages, reloading them when a jump left a page of history. */
  jumpToLatest: (channelId: string) => Promise<void>;
  createChannel: (input: CreateChannelInput) => Promise<ChannelDTO | null>;
  createWorkspace: (name: string) => Promise<WorkspaceDTO | null>;
  reset: () => void;
}

const initialState = {
  workspaces: [] as WorkspaceDTO[],
  activeWorkspaceId: null as string | null,
  channels: [] as ChannelDTO[],
  activeChannelId: null as string | null,
  messagesByChannel: {} as Record<string, MessageDTO[]>,
  hasMoreByChannel: {} as Record<string, boolean>,
  historyWindowByChannel: {} as Record<string, boolean>,
  presence: {} as Record<string, DisplayPresenceStatus>,
  workspaceMembers: [] as WorkspaceMemberDTO[],
  myWorkspaceMember: null as WorkspaceMemberDTO | null,
  loadingMembers: false,
  membersError: null as string | null,
  typingByChannel: {} as Record<string, TypingUser[]>,
  quoteIdsByChannel: {} as Record<string, string[]>,
  requestGenerationsByChannel: {} as Record<string, number>,
  selectionMode: false,
  selectedMessageIds: [] as string[],
  forwardMessageIds: null as string[] | null,
  pinnedPanelOpen: false,
  favoritesPanelOpen: false,
  loadingWorkspaces: false,
  loadingChannels: false,
  loadingMessages: false,
  loadingOlder: false,
  error: null as string | null,
};

export function mergeChannelMessages(current: MessageDTO[], incoming: MessageDTO[]): MessageDTO[] {
  const next = new Map(current.map((msg) => [msg.id, msg]));
  for (const raw of incoming) {
    const msg = normalizeMessageForStore(raw);
    if (msg.clientTempId || msg.clientMessageId) {
      const clientKey = msg.clientTempId || msg.clientMessageId;
      for (const existing of next.values()) {
        if (
          existing.id !== msg.id &&
          (existing.clientTempId === clientKey || existing.clientMessageId === clientKey) &&
          existing.author.id === msg.author.id
        ) {
          next.delete(existing.id);
        }
      }
    }
    const previous = next.get(msg.id);
    next.set(msg.id, {
      ...previous,
      ...msg,
      deliveryState: msg.deliveryState ?? previous?.deliveryState ?? "sent",
    });
  }
  return [...next.values()].sort(
    (a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
  );
}

function normalizeMessageForStore(message: MessageDTO): MessageDTO {
  return {
    ...message,
    quotations: message.quotations ?? [],
    forward: message.forward ?? null,
    revisionCount: message.revisionCount ?? 0,
    mentions: message.mentions ?? [],
    channelReferences: message.channelReferences ?? [],
    linkPreviews: message.linkPreviews ?? [],
    reactions: message.reactions ?? [],
    attachments: message.attachments ?? [],
    replyToMessageId: message.replyToMessageId ?? null,
    replyTo: message.replyTo ?? null,
    thread: message.thread ?? null,
  };
}

function patchMessageFlag(
  messagesByChannel: Record<string, MessageDTO[]>,
  messageId: string,
  patch: Partial<MessageDTO>,
): Record<string, MessageDTO[]> {
  const next = { ...messagesByChannel };
  for (const [channelId, messages] of Object.entries(next)) {
    next[channelId] = messages.map((item) =>
      item.id === messageId ? { ...item, ...patch } : item,
    );
  }
  return next;
}

/** The workspace being selected, before `activeWorkspaceId` says so. */
let selectingWorkspaceId: string | null = null;

function cachedRows<T>(key: string): Promise<T[] | null> {
  return readCachedRows<T>(key);
}

function saveCachedRows(
  key: string,
  kind: "channel" | "dm",
  targetId: string,
  rows: unknown[],
  workspaceId?: string | null,
): void {
  void writeCachedRows(key, kind, targetId, rows, workspaceId);
}

export const useChatStore = create<ChatState>((set, get) => ({
  ...initialState,

  attachRealtime() {
    return socketManager.bindSocket("chat", (socket, generation) => {
      const isActive = () => generation === socketManager.currentGeneration;

      const normalizeMessage = (message: MessageDTO): MessageDTO =>
        normalizeMessageForStore(message);

      const upsertMessage = (message: MessageDTO) => {
        if (message.parentId) return;
        const normalized = normalizeMessage(message);
        set((state) => {
          const existing = state.messagesByChannel[normalized.channelId] ?? [];
          if (existing.some((item) => item.id === normalized.id)) {
            return {
              messagesByChannel: {
                ...state.messagesByChannel,
                [normalized.channelId]: existing.map((item) =>
                  item.id === normalized.id ? normalized : item,
                ),
              },
            };
          }

          const withoutPendingDuplicate = existing.filter((item) => {
            if (!item.clientTempId || item.deliveryState !== "sending") return true;
            if (normalized.clientMessageId && item.clientTempId === normalized.clientMessageId) {
              return false;
            }
            if (item.author.id !== normalized.author.id) return true;
            return item.content !== normalized.content;
          });

          return {
            messagesByChannel: {
              ...state.messagesByChannel,
              [normalized.channelId]: [...withoutPendingDuplicate, normalized],
            },
          };
        });
      };

      const onNew = (message: MessageDTO) => {
        if (!isActive()) return;
        if (message.parentId) {
          void import("./thread.js").then(({ useThreadStore }) => {
            useThreadStore.getState().upsertThreadReply(message.parentId!, message);
          });
          return;
        }
        upsertMessage({ ...message, deliveryState: undefined });
      };

      const onThreadReply = (message: MessageDTO) => {
        if (!isActive()) return;
        if (!message.parentId) return;
        void import("./thread.js").then(({ useThreadStore }) => {
          useThreadStore.getState().upsertThreadReply(message.parentId!, message);
        });
      };

      const onThreadSummary = (update: ThreadSummaryUpdateDTO) => {
        if (!isActive()) return;
        void import("./thread.js").then(({ useThreadStore }) => {
          useThreadStore.getState().applyThreadSummary(update);
        });
      };

      const onReactionUpdated = (update: ReactionUpdatedDTO) => {
        if (!isActive()) return;
        void import("./thread.js").then(({ useThreadStore }) => {
          useThreadStore
            .getState()
            .updateMessageReactions(
              update.messageId,
              update.reactions,
              update.channelId,
              update.threadRootMessageId,
            );
        });
      };

      const onUpdated = (message: MessageDTO) => {
        if (!isActive()) return;
        const normalized = normalizeMessage(message);
        set((state) => {
          const existing = state.messagesByChannel[normalized.channelId];
          if (!existing) return state;
          return {
            messagesByChannel: {
              ...state.messagesByChannel,
              [normalized.channelId]: existing.map((m) =>
                m.id === normalized.id ? normalized : m,
              ),
            },
          };
        });
      };

      const onDeleted = (payload: { channelId: string; messageId: string }) => {
        if (!isActive()) return;
        // Deleted for everyone: the local search copy goes too.
        void window.orrbit?.localCore?.remove([payload.messageId]).catch(() => undefined);
        set((state) => {
          const existing = state.messagesByChannel[payload.channelId];
          if (!existing) return state;
          return {
            messagesByChannel: {
              ...state.messagesByChannel,
              [payload.channelId]: existing.filter((m) => m.id !== payload.messageId),
            },
          };
        });
      };

      const onTyping = (payload: TypingUpdateDTO) => {
        if (!isActive()) return;
        set((state) => {
          const current = state.typingByChannel[payload.channelId] ?? [];
          const others = current.filter((u) => u.userId !== payload.userId);
          const next = payload.isTyping
            ? [...others, { userId: payload.userId, displayName: payload.displayName }]
            : others;
          return {
            typingByChannel: { ...state.typingByChannel, [payload.channelId]: next },
          };
        });
      };

      const onPresence = (payload: {
        userId: string;
        presenceStatus: DisplayPresenceStatus;
        isConnected?: boolean;
        lastSeenAt?: string | null;
        revision?: number;
      }) => {
        if (!isActive()) return;
        // Canonical presence store owns live state and mirrors into chat surfaces.
        void import("./presence.js").then(({ usePresenceStore }) => {
          usePresenceStore.getState().applyPresenceEvent(payload);
        });
      };

      const onWorkspaceMemberPresence = (payload: {
        workspaceId: string;
        userId: string;
        presenceStatus: DisplayPresenceStatus;
        isConnected: boolean;
        lastSeenAt: string | null;
      }) => {
        if (!isActive()) return;
        if (payload.workspaceId !== get().activeWorkspaceId) return;
        onPresence(payload);
      };

      const onProfileUpdated = (payload: {
        userId: string;
        displayName?: string;
        avatarUrl?: string | null;
        username?: string | null;
      }) => {
        if (!isActive()) return;
        set((state) => ({
          workspaceMembers: state.workspaceMembers.map((member) =>
            member.user.id === payload.userId
              ? {
                  ...member,
                  user: {
                    ...member.user,
                    displayName: payload.displayName ?? member.user.displayName,
                    avatarUrl:
                      payload.avatarUrl !== undefined ? payload.avatarUrl : member.user.avatarUrl,
                    username:
                      payload.username !== undefined ? payload.username : member.user.username,
                  },
                }
              : member,
          ),
        }));
        void import("./userProfile.js").then(({ useUserProfileStore }) => {
          const store = useUserProfileStore.getState();
          if (store.userId === payload.userId) {
            void store.refreshCompact();
            void store.refreshFull();
          }
        });
      };

      const onMediaAttachmentUpdated = (payload: {
        attachment: import("@orrbit/shared").MediaAttachmentDTO;
        channelId: string | null;
      }) => {
        if (!isActive() || !payload.channelId) return;
        set((state) => {
          const existing = state.messagesByChannel[payload.channelId!];
          if (!existing) return state;
          return {
            messagesByChannel: {
              ...state.messagesByChannel,
              [payload.channelId!]: existing.map((message) => {
                const attachments = message.attachments ?? [];
                if (!attachments.some((item) => item.id === payload.attachment.id)) return message;
                return {
                  ...message,
                  attachments: attachments.map((item) =>
                    item.id === payload.attachment.id
                      ? { ...payload.attachment, sortOrder: item.sortOrder, caption: item.caption }
                      : item,
                  ),
                };
              }),
            },
          };
        });
      };

      socket.on(SOCKET_EVENTS.MESSAGE_NEW, onNew);
      socket.on(SOCKET_EVENTS.MESSAGE_UPDATED, onUpdated);
      socket.on(SOCKET_EVENTS.MESSAGE_DELETED, onDeleted);
      socket.on(SOCKET_EVENTS.THREAD_REPLY_NEW, onThreadReply);
      socket.on(SOCKET_EVENTS.THREAD_SUMMARY_UPDATED, onThreadSummary);
      socket.on(SOCKET_EVENTS.REACTION_UPDATED, onReactionUpdated);
      socket.on(SOCKET_EVENTS.TYPING_UPDATE, onTyping);
      socket.on(SOCKET_EVENTS.PRESENCE_UPDATED, onPresence);
      socket.on(SOCKET_EVENTS.WORKSPACE_MEMBER_PRESENCE_UPDATED, onWorkspaceMemberPresence);
      socket.on(SOCKET_EVENTS.PROFILE_UPDATED, onProfileUpdated);
      socket.on(SOCKET_EVENTS.MEDIA_ATTACHMENT_UPDATED, onMediaAttachmentUpdated);

      const onPinUpdated = (payload: { messageId: string; pinned: boolean }) => {
        if (!isActive()) return;
        set((state) => ({
          messagesByChannel: patchMessageFlag(state.messagesByChannel, payload.messageId, {
            pinnedByMe: payload.pinned,
          }),
        }));
      };

      const onSaveUpdated = (payload: { messageId: string; saved: boolean }) => {
        if (!isActive()) return;
        set((state) => ({
          messagesByChannel: patchMessageFlag(state.messagesByChannel, payload.messageId, {
            savedByMe: payload.saved,
          }),
        }));
      };

      socket.on(SOCKET_EVENTS.MESSAGE_PIN_UPDATED, onPinUpdated);
      socket.on(SOCKET_EVENTS.MESSAGE_SAVE_UPDATED, onSaveUpdated);

      return () => {
        socket.off(SOCKET_EVENTS.MESSAGE_NEW, onNew);
        socket.off(SOCKET_EVENTS.MESSAGE_UPDATED, onUpdated);
        socket.off(SOCKET_EVENTS.MESSAGE_DELETED, onDeleted);
        socket.off(SOCKET_EVENTS.THREAD_REPLY_NEW, onThreadReply);
        socket.off(SOCKET_EVENTS.THREAD_SUMMARY_UPDATED, onThreadSummary);
        socket.off(SOCKET_EVENTS.REACTION_UPDATED, onReactionUpdated);
        socket.off(SOCKET_EVENTS.TYPING_UPDATE, onTyping);
        socket.off(SOCKET_EVENTS.PRESENCE_UPDATED, onPresence);
        socket.off(SOCKET_EVENTS.WORKSPACE_MEMBER_PRESENCE_UPDATED, onWorkspaceMemberPresence);
        socket.off(SOCKET_EVENTS.PROFILE_UPDATED, onProfileUpdated);
        socket.off(SOCKET_EVENTS.MEDIA_ATTACHMENT_UPDATED, onMediaAttachmentUpdated);
        socket.off(SOCKET_EVENTS.MESSAGE_PIN_UPDATED, onPinUpdated);
        socket.off(SOCKET_EVENTS.MESSAGE_SAVE_UPDATED, onSaveUpdated);
      };
    });
  },

  async restoreSubscriptions() {
    const { activeWorkspaceId, activeChannelId } = get();
    if (activeWorkspaceId) socketManager.joinWorkspace(activeWorkspaceId);
    if (activeChannelId) {
      socketManager.joinChannel(activeChannelId);
      await get().syncMissedMessages(activeChannelId);
    }
  },

  async loadWorkspaces() {
    set({ loadingWorkspaces: true, error: null });
    // Starting up: show what this computer kept at once, then catch up with the server.
    const shownFromCache = get().workspaces.length === 0 && (await get().showCachedWorkspaces());
    try {
      const workspaces = await api.listWorkspaces();
      set({ workspaces, loadingWorkspaces: false });
      const accountId = useAuthStore.getState().user?.id;
      if (accountId) saveCachedRows("navigation:workspaces", "channel", accountId, workspaces);
      const current = get().activeWorkspaceId ?? selectingWorkspaceId;
      const target =
        current && workspaces.some((workspace) => workspace.id === current)
          ? current
          : (workspaces[0]?.id ?? null);
      if (target && target !== current) {
        await get().selectWorkspace(target);
      } else if (!target) {
        set({
          activeWorkspaceId: null,
          channels: [],
          activeChannelId: null,
          messagesByChannel: {},
          workspaceMembers: [],
          myWorkspaceMember: null,
        });
        // Account shell stays available — never trap the user on a workspace gate.
        void import("./ui.js").then(({ useUiStore }) => useUiStore.getState().selectHome());
      }
    } catch (err) {
      if (shownFromCache && get().activeWorkspaceId) {
        set({ loadingWorkspaces: false });
        return;
      }
      const workspaces = (await cachedRows<WorkspaceDTO>("navigation:workspaces")) ?? [];
      set({
        workspaces,
        loadingWorkspaces: false,
        error: workspaces.length ? null : toMessage(err),
      });
      const target = get().activeWorkspaceId ?? workspaces[0]?.id;
      if (target) await get().selectWorkspace(target);
    }
  },

  async showCachedWorkspaces() {
    const workspaces = (await cachedRows<WorkspaceDTO>("navigation:workspaces")) ?? [];
    if (workspaces.length === 0 || get().workspaces.length > 0) return false;
    set({ workspaces });
    const remembered = get().activeWorkspaceId;
    const target =
      remembered && workspaces.some((workspace) => workspace.id === remembered)
        ? remembered
        : workspaces[0]!.id;
    // Shows the kept channels and messages at once, and asks the server for fresh ones.
    if (target !== remembered) void get().selectWorkspace(target);
    return true;
  },

  async selectWorkspace(workspaceId) {
    selectingWorkspaceId = workspaceId;
    const previousChannelId = get().activeChannelId;
    if (previousChannelId) {
      socketManager.leaveChannel(previousChannelId);
    }
    useVoiceStore.getState().clearPresence();
    const cachedChannels =
      (await cachedRows<ChannelDTO>(`navigation:channels:${workspaceId}`).catch(() => null)) ?? [];
    if (selectingWorkspaceId !== workspaceId) return;
    selectingWorkspaceId = null;
    set({
      activeWorkspaceId: workspaceId,
      loadingChannels: cachedChannels.length === 0,
      channels: cachedChannels,
      activeChannelId: null,
      workspaceMembers: [],
      myWorkspaceMember: null,
      error: null,
    });
    socketManager.joinWorkspace(workspaceId);
    try {
      const channels = await api.listChannels(workspaceId);
      // Another workspace was chosen meanwhile: its channels are on their way.
      if (get().activeWorkspaceId !== workspaceId) return;
      set({ channels, loadingChannels: false });
      saveCachedRows(
        `navigation:channels:${workspaceId}`,
        "channel",
        workspaceId,
        channels,
        workspaceId,
      );
      void get().loadWorkspaceMembers(workspaceId);
      void useVoiceStore.getState().refreshWorkspacePresence(workspaceId);
      const first = channels[0];
      if (first) await get().selectChannel(first.id);
    } catch (err) {
      if (get().activeWorkspaceId !== workspaceId) return;
      const channels = (await cachedRows<ChannelDTO>(`navigation:channels:${workspaceId}`)) ?? [];
      void get().loadWorkspaceMembers(workspaceId);
      set({
        channels,
        loadingChannels: false,
        error: channels.length ? null : toMessage(err),
      });
      void useVoiceStore.getState().refreshWorkspacePresence(workspaceId);
      if (channels[0]) await get().selectChannel(channels[0].id);
    }
  },

  async selectChannel(channelId) {
    const previous = get().activeChannelId;
    if (previous && previous !== channelId) {
      socketManager.leaveChannel(previous);
    }

    const nextGen = (get().requestGenerationsByChannel[channelId] ?? 0) + 1;
    set((state) => ({
      activeChannelId: channelId,
      requestGenerationsByChannel: {
        ...state.requestGenerationsByChannel,
        [channelId]: nextGen,
      },
      selectionMode: false,
      selectedMessageIds: [],
      forwardMessageIds: null,
      pinnedPanelOpen: false,
      favoritesPanelOpen: false,
    }));
    socketManager.joinChannel(channelId);

    if (get().channels.find((channel) => channel.id === channelId)?.kind !== "TEXT") {
      set({ loadingMessages: false, error: null });
      return;
    }

    const cached = await cachedRows<MessageDTO>(`messages:channel:${channelId}`).catch(() => null);
    if (cached?.length) {
      set((state) => {
        if (state.requestGenerationsByChannel[channelId] !== nextGen) return state;
        const existing = state.messagesByChannel[channelId] ?? [];
        const merged = mergeChannelMessages(existing, cached.map(normalizeMessageForStore));
        const isCurrentlyActive = state.activeChannelId === channelId;
        return {
          messagesByChannel: {
            ...state.messagesByChannel,
            [channelId]: merged,
          },
          loadingMessages: isCurrentlyActive ? false : state.loadingMessages,
        };
      });
    }

    const hasExistingMessages = Boolean(get().messagesByChannel[channelId]?.length);
    set({ loadingMessages: !hasExistingMessages, error: null });

    try {
      const page = await api.listMessages(channelId, { limit: LIMITS.MESSAGE_PAGE_SIZE });
      set((state) => {
        if (state.requestGenerationsByChannel[channelId] !== nextGen) return state;

        // A page of history left by a jump would leave a gap before the latest page: drop it.
        // Messages deleted while the app was closed go (the kept copy still had them).
        const shown = state.messagesByChannel[channelId] ?? [];
        const existing = state.historyWindowByChannel[channelId]
          ? []
          : reconcileWithLatestPage(shown, page.messages, page.hasMore, {
              pending: (item) =>
                Boolean(item.clientTempId) ||
                (item.deliveryState !== undefined && item.deliveryState !== "sent"),
              outsidePage: (item) => Boolean(item.parentId),
            });
        if (!state.historyWindowByChannel[channelId]) forgetDropped(shown, existing);
        const mergedMessages = mergeChannelMessages(
          existing,
          page.messages.map(normalizeMessageForStore),
        );
        const isCurrentlyActive = state.activeChannelId === channelId;

        return {
          loadingMessages: isCurrentlyActive ? false : state.loadingMessages,
          messagesByChannel: {
            ...state.messagesByChannel,
            [channelId]: mergedMessages,
          },
          hasMoreByChannel: { ...state.hasMoreByChannel, [channelId]: page.hasMore },
          historyWindowByChannel: { ...state.historyWindowByChannel, [channelId]: false },
        };
      });

      const latest = latestKept(get().messagesByChannel[channelId] ?? [], keepChannelMessage);
      if (latest.length > 0) {
        saveCachedRows(
          `messages:channel:${channelId}`,
          "channel",
          channelId,
          latest,
          get().activeWorkspaceId,
        );
      }
    } catch (err) {
      set((state) => {
        if (state.requestGenerationsByChannel[channelId] !== nextGen) return state;
        const current = state.messagesByChannel[channelId] ?? [];
        const isCurrentlyActive = state.activeChannelId === channelId;
        return {
          loadingMessages: isCurrentlyActive ? false : state.loadingMessages,
          error: current.length ? null : toMessage(err),
        };
      });
    }
  },

  async loadWorkspaceMembers(workspaceId) {
    set({ loadingMembers: true, membersError: null });
    try {
      const page = await api.listWorkspaceMembers(workspaceId, { limit: 100 });
      const userId = useAuthStore.getState().user?.id;
      const myWorkspaceMember = page.members.find((member) => member.user.id === userId) ?? null;
      const presence = Object.fromEntries(
        page.members.map((member) => [member.user.id, member.presenceStatus ?? "offline"]),
      ) as Record<string, DisplayPresenceStatus>;
      if (get().activeWorkspaceId !== workspaceId) return;
      set((state) => ({
        workspaceMembers: page.members,
        myWorkspaceMember,
        loadingMembers: false,
        membersError: null,
        presence: { ...state.presence, ...presence },
      }));
      saveCachedRows(
        `navigation:members:${workspaceId}`,
        "channel",
        workspaceId,
        page.members,
        workspaceId,
      );
      void import("./presence.js").then(({ usePresenceStore }) => {
        const store = usePresenceStore.getState();
        for (const member of page.members) {
          store.hydrateFromDto(
            member.user.id,
            member.presenceStatus ?? "offline",
            member.isConnected,
            member.lastSeenAt,
            0,
          );
        }
      });
    } catch (err) {
      // Offline: the members this computer kept, their presence unknown until the server answers.
      const kept = await cachedRows<WorkspaceMemberDTO>(`navigation:members:${workspaceId}`).catch(
        () => null,
      );
      if (get().activeWorkspaceId !== workspaceId) return;
      if (kept?.length) {
        const userId = useAuthStore.getState().user?.id;
        const members = kept.map((member) => ({
          ...member,
          presenceStatus: "offline" as const,
          isConnected: false,
        }));
        set({
          workspaceMembers: members,
          myWorkspaceMember: members.find((member) => member.user.id === userId) ?? null,
          loadingMembers: false,
          membersError: null,
        });
        return;
      }
      set({ loadingMembers: false, membersError: toMessage(err) });
    }
  },

  async updateWorkspaceDetails(workspaceId, input) {
    try {
      const workspace = await api.updateWorkspace(workspaceId, input);
      set((state) => ({
        workspaces: state.workspaces.map((item) =>
          item.id === workspaceId ? { ...item, ...workspace } : item,
        ),
        error: null,
      }));
      return true;
    } catch (err) {
      set({ error: toMessage(err) });
      return false;
    }
  },

  async updateWorkspaceFeatures(workspaceId, input) {
    try {
      const workspace = await api.updateWorkspaceFeatures(workspaceId, input);
      set((state) => ({
        workspaces: state.workspaces.map((item) =>
          item.id === workspaceId ? { ...item, ...workspace } : item,
        ),
        error: null,
      }));
      return true;
    } catch (err) {
      set({ error: toMessage(err) });
      return false;
    }
  },

  async deleteWorkspaceById(workspaceId, input) {
    try {
      const { job } = await api.deleteWorkspace(workspaceId, input);
      set((state) => ({
        workspaces: state.workspaces.map((workspace) =>
          workspace.id === workspaceId
            ? {
                ...workspace,
                lifecycleState: "deletion_pending",
                deletionScheduledAt: job.runAfter,
              }
            : workspace,
        ),
      }));
      return true;
    } catch (err) {
      set({ error: toMessage(err) });
      return false;
    }
  },

  async updateChannelDetails(channelId, input) {
    try {
      const channel = await api.updateChannel(channelId, input);
      set((state) => ({
        channels: state.channels.map((item) => (item.id === channelId ? channel : item)),
        error: null,
      }));
      return true;
    } catch (err) {
      set({ error: toMessage(err) });
      return false;
    }
  },

  async deleteChannelById(channelId) {
    try {
      await api.deleteChannel(channelId);
      const channels = get().channels.filter((channel) => channel.id !== channelId);
      set({ channels });
      if (get().activeChannelId === channelId) {
        const next = channels[0]?.id;
        if (next) await get().selectChannel(next);
        else set({ activeChannelId: null });
      }
      return true;
    } catch (err) {
      set({ error: toMessage(err) });
      return false;
    }
  },

  async updateMyWorkspaceProfile(displayName) {
    const workspaceId = get().activeWorkspaceId;
    if (!workspaceId) return false;
    try {
      const member = await api.updateMyWorkspaceProfile(workspaceId, displayName);
      set((state) => ({
        workspaceMembers: state.workspaceMembers.map((item) =>
          item.id === member.id ? member : item,
        ),
        myWorkspaceMember: member,
        error: null,
      }));
      return true;
    } catch (err) {
      set({ error: toMessage(err) });
      return false;
    }
  },

  async removeWorkspaceMember(memberId) {
    const workspaceId = get().activeWorkspaceId;
    if (!workspaceId) return false;
    try {
      await api.removeWorkspaceMember(workspaceId, memberId);
      set((state) => ({
        workspaceMembers: state.workspaceMembers.filter((member) => member.id !== memberId),
        error: null,
      }));
      return true;
    } catch (err) {
      set({ error: toMessage(err) });
      return false;
    }
  },

  getMemberDisplayName(userId, fallback) {
    const member = get().workspaceMembers.find((item) => item.user.id === userId);
    return member ? resolveWorkspaceMemberName(member) : fallback;
  },

  async loadOlderMessages(channelId) {
    const current = get().messagesByChannel[channelId] ?? [];
    const oldest = current[0];
    if (!oldest || get().loadingOlder) return;

    set({ loadingOlder: true });
    try {
      const page = await api.listMessages(channelId, {
        before: oldest.id,
        limit: LIMITS.MESSAGE_PAGE_SIZE,
      });
      set((state) => ({
        loadingOlder: false,
        messagesByChannel: {
          ...state.messagesByChannel,
          [channelId]: mergeChannelMessages(
            state.messagesByChannel[channelId] ?? [],
            page.messages.map(normalizeMessageForStore),
          ),
        },
        hasMoreByChannel: { ...state.hasMoreByChannel, [channelId]: page.hasMore },
      }));
    } catch (err) {
      set({ loadingOlder: false, error: toMessage(err) });
    }
  },

  sendMessage(channelId, input) {
    const user = useAuthStore.getState().user;
    if (!user) return;

    const content = input.content.trim();
    const attachmentIds = input.attachmentIds ?? [];
    if (!content && attachmentIds.length === 0) return;

    const tempId = `temp-${crypto.randomUUID()}`;
    const optimistic: MessageDTO = {
      id: tempId,
      clientTempId: tempId,
      channelId,
      parentId: null,
      replyToMessageId: input.replyToMessageId ?? null,
      replyTo: null,
      quotations: [],
      forward: null,
      type: "text",
      content,
      author: {
        id: user.id,
        displayName: user.displayName ?? user.email,
        avatarUrl: user.avatarUrl ?? null,
      },
      isEdited: false,
      revisionCount: 0,
      mentions: [],
      channelReferences: [],
      linkPreviews: [],
      reactions: [],
      attachments: [],
      thread: null,
      deliveryState: "sending",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    set((state) => {
      const existing = state.messagesByChannel[channelId] ?? [];
      return {
        messagesByChannel: {
          ...state.messagesByChannel,
          [channelId]: [...existing, optimistic],
        },
      };
    });

    const markFailed = () => {
      set((state) => ({
        messagesByChannel: {
          ...state.messagesByChannel,
          [channelId]: (state.messagesByChannel[channelId] ?? []).map((item) =>
            item.clientTempId === tempId ? { ...item, deliveryState: "failed" as const } : item,
          ),
        },
      }));
    };

    const quotedMessageIds = input.quotedMessageIds ?? get().quoteIdsByChannel[channelId] ?? [];
    const payload = {
      content,
      mentionedUserIds: input.mentionedUserIds,
      mentionedChannelIds: input.mentionedChannelIds,
      replyToMessageId: input.replyToMessageId ?? null,
      quotedMessageIds,
      attachmentIds,
      localAttachmentIds: input.localAttachmentIds,
      attachmentSpoilers: input.attachmentSpoilers ?? [],
      captions: input.captions,
      temporary: input.temporary,
      clientMessageId: tempId,
    };

    if (quotedMessageIds.length > 0) {
      set((state) => ({
        quoteIdsByChannel: { ...state.quoteIdsByChannel, [channelId]: [] },
      }));
    }
    void outbox
      .enqueue({
        clientMessageId: tempId,
        kind: "channel",
        targetId: channelId,
        workspaceId: get().activeWorkspaceId,
        payload,
        createdAt: optimistic.createdAt,
      })
      .catch(() => markFailed());
  },

  async cancelWorkspaceDeletion(workspaceId, password) {
    try {
      await api.cancelWorkspaceDeletion(workspaceId, password);
      set((state) => ({
        workspaces: state.workspaces.map((workspace) =>
          workspace.id === workspaceId
            ? { ...workspace, lifecycleState: "active", deletionScheduledAt: null }
            : workspace,
        ),
      }));
      return true;
    } catch (err) {
      set({ error: toMessage(err) });
      return false;
    }
  },

  async applySyncEvent(event) {
    if (!("scopeKind" in event)) {
      await get().loadWorkspaces();
      return;
    }
    if (event.scopeKind === "workspace" && event.scopeId !== get().activeWorkspaceId) {
      return;
    }
    if (event.type === "message.deleted") {
      set((state) => ({
        messagesByChannel: Object.fromEntries(
          Object.entries(state.messagesByChannel).map(([channelId, messages]) => [
            channelId,
            messages.filter((message) => message.id !== event.entityId),
          ]),
        ),
      }));
      return;
    }
    if (
      event.type.startsWith("message.") ||
      event.type.startsWith("reaction.") ||
      event.type.startsWith("thread.")
    ) {
      const channelId = String(event.payload.channelId ?? "");
      if (!channelId || channelId !== get().activeChannelId) return;
      const page = await api.listMessages(channelId, {
        around: event.entityId,
        limit: LIMITS.MESSAGE_PAGE_SIZE,
      });
      set((state) => {
        const current = state.messagesByChannel[channelId] ?? [];
        const incoming = page.messages.map(normalizeMessageForStore);
        const incomingIds = new Set(incoming.map((message) => message.id));
        return {
          messagesByChannel: {
            ...state.messagesByChannel,
            [channelId]: [
              ...current.filter((message) => !incomingIds.has(message.id)),
              ...incoming,
            ].sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
          },
        };
      });
      return;
    }
    if (event.type.startsWith("channel.")) {
      const workspaceId = get().activeWorkspaceId;
      if (workspaceId) {
        const channels = await api.listChannels(workspaceId);
        set({ channels });
        useVoiceStore.getState().prunePresenceToChannels(channels.map((channel) => channel.id));
        void useVoiceStore.getState().refreshWorkspacePresence(workspaceId);
      }
      return;
    }
    if (event.type.startsWith("member.") || event.type.startsWith("role.")) {
      await get().loadWorkspaces();
      const workspaceId = get().activeWorkspaceId;
      if (workspaceId) await get().loadWorkspaceMembers(workspaceId);
      return;
    }
    if (event.type === "workspace.access.revoked") {
      const revokedWorkspaceId = String(event.payload.workspaceId ?? event.entityId);
      if (get().activeWorkspaceId === revokedWorkspaceId) {
        const channelIds = new Set(get().channels.map((channel) => channel.id));
        useVoiceStore.getState().clearPresence();
        set((state) => ({
          activeWorkspaceId: null,
          activeChannelId: null,
          channels: [],
          workspaceMembers: [],
          myWorkspaceMember: null,
          messagesByChannel: Object.fromEntries(
            Object.entries(state.messagesByChannel).filter(
              ([channelId]) => !channelIds.has(channelId),
            ),
          ),
        }));
      }
      await get().loadWorkspaces();
    }
  },

  retryMessage(channelId, clientTempId) {
    void outbox.retry(clientTempId);
  },

  cancelPendingMessage(clientTempId) {
    void outbox.cancel(clientTempId);
  },

  editQueuedMessage(clientTempId, content) {
    void outbox.edit(clientTempId, content);
  },

  applyOutboxEvent(event) {
    const user = useAuthStore.getState().user;
    if (!user) return;
    if (event.type === "sent" && event.record.kind === "channel" && event.record.payload.parentId) {
      return;
    }
    if (event.type === "sent" && event.record.kind === "channel") {
      const persisted = event.message as MessageDTO;
      const channelId = event.record.targetId;
      set((state) => {
        const existing = state.messagesByChannel[channelId] ?? [];
        return {
          messagesByChannel: {
            ...state.messagesByChannel,
            [channelId]: [
              ...existing.filter(
                (item) =>
                  item.clientTempId !== event.record.clientMessageId && item.id !== persisted.id,
              ),
              { ...normalizeMessageForStore(persisted), deliveryState: "sent" as const },
            ],
          },
        };
      });
      void window.orrbit.offline.deleteDraft(event.record.accountId, `channel:${channelId}:main`);
      void api.putChannelDraft(channelId, { draftKey: "main", content: "" }).catch(() => undefined);
      return;
    }
    const records =
      event.type === "hydrated"
        ? event.records.filter((record) => record.kind === "channel" && !record.payload.parentId)
        : event.type === "changed" &&
            event.record.kind === "channel" &&
            !event.record.payload.parentId
          ? [event.record]
          : [];
    for (const record of records) {
      if (record.lastErrorCode === "MISSING_ATTACHMENT") {
        set({ error: "An attachment source file was moved or deleted." });
      }
      set((state) => {
        const existing = state.messagesByChannel[record.targetId] ?? [];
        if (record.state === "cancelled") {
          return {
            messagesByChannel: {
              ...state.messagesByChannel,
              [record.targetId]: existing.filter(
                (item) => item.clientTempId !== record.clientMessageId,
              ),
            },
          };
        }
        const optimistic: MessageDTO = {
          id: record.clientMessageId,
          clientTempId: record.clientMessageId,
          clientMessageId: record.clientMessageId,
          channelId: record.targetId,
          parentId: record.payload.parentId ?? null,
          replyToMessageId: record.payload.replyToMessageId ?? null,
          replyTo: null,
          quotations: [],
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
          attachments: [],
          thread: null,
          deliveryState: record.state === "failed" ? "failed" : "sending",
          createdAt: record.createdAt,
          updatedAt: record.updatedAt,
        };
        const index = existing.findIndex((item) => item.clientTempId === record.clientMessageId);
        const next =
          index < 0
            ? [...existing, optimistic]
            : existing.map((item, itemIndex) => (itemIndex === index ? optimistic : item));
        return {
          messagesByChannel: {
            ...state.messagesByChannel,
            [record.targetId]: next,
          },
        };
      });
    }
  },

  async toggleReaction(channelId, messageId, emoji) {
    try {
      await api.toggleMessageReaction(messageId, emoji);
    } catch (err) {
      set({ error: toMessage(err) });
    }
  },

  async sendGifMessage(channelId, gif, parentId = null) {
    if (!navigator.onLine || socketManager.connectionState !== "connected") return;
    const clientTempId = `gif-${Date.now()}`;
    const user = useAuthStore.getState().user;
    const optimistic: import("@orrbit/shared").MessageDTO = {
      id: clientTempId,
      channelId,
      parentId,
      replyToMessageId: null,
      replyTo: null,
      quotations: [],
      forward: null,
      type: "gif",
      content: gif.title ?? "GIF",
      author: {
        id: user?.id ?? "me",
        displayName: user?.displayName ?? "You",
        avatarUrl: user?.avatarUrl ?? null,
      },
      isEdited: false,
      revisionCount: 0,
      mentions: [],
      channelReferences: [],
      gifEmbed: gif,
      reactions: [],
      attachments: [],
      thread: null,
      deliveryState: "sending",
      clientTempId,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    if (parentId) {
      void import("./thread.js").then(({ useThreadStore }) => {
        useThreadStore.getState().upsertThreadReply(parentId, optimistic);
      });
    } else {
      set((state) => ({
        messagesByChannel: {
          ...state.messagesByChannel,
          [channelId]: [
            ...(state.messagesByChannel[channelId] ?? []),
            normalizeMessageForStore(optimistic),
          ],
        },
      }));
    }

    try {
      const result = await api.sendGifMessage(channelId, {
        provider: gif.provider as "internal" | "giphy" | "custom",
        providerGifId: gif.provider === "internal" ? undefined : gif.providerGifId,
        internalGifId:
          gif.internalGifId ?? (gif.provider === "internal" ? gif.providerGifId : undefined),
        title: gif.title,
        originalUrl: gif.originalUrl,
        previewUrl: gif.previewUrl,
        width: gif.width,
        height: gif.height,
        parentId,
      });
      const persisted = result.message;
      if (parentId) {
        void import("./thread.js").then(({ useThreadStore }) => {
          const store = useThreadStore.getState();
          const existing = store.repliesByThread[parentId] ?? [];
          const filtered = existing.filter(
            (item) => item.clientTempId !== clientTempId && item.id !== persisted.id,
          );
          store.upsertThreadReply(parentId, {
            ...normalizeMessageForStore(persisted),
            deliveryState: "sent",
          });
          if (filtered.length !== existing.length) {
            useThreadStore.setState({
              repliesByThread: {
                ...store.repliesByThread,
                [parentId]: [
                  ...filtered.filter((item) => item.id !== persisted.id),
                  { ...normalizeMessageForStore(persisted), deliveryState: "sent" },
                ],
              },
            });
          }
        });
        return;
      }
      set((state) => {
        const existing = state.messagesByChannel[channelId] ?? [];
        const withoutTemp = existing.filter((item) => item.clientTempId !== clientTempId);
        if (withoutTemp.some((item) => item.id === persisted.id)) {
          return {
            messagesByChannel: { ...state.messagesByChannel, [channelId]: withoutTemp },
          };
        }
        return {
          messagesByChannel: {
            ...state.messagesByChannel,
            [channelId]: [...withoutTemp, normalizeMessageForStore(persisted)],
          },
        };
      });
    } catch {
      if (parentId) {
        void import("./thread.js").then(({ useThreadStore }) => {
          useThreadStore.setState((state) => ({
            repliesByThread: {
              ...state.repliesByThread,
              [parentId]: (state.repliesByThread[parentId] ?? []).map((item) =>
                item.clientTempId === clientTempId ? { ...item, deliveryState: "failed" } : item,
              ),
            },
          }));
        });
        return;
      }
      set((state) => ({
        messagesByChannel: {
          ...state.messagesByChannel,
          [channelId]: (state.messagesByChannel[channelId] ?? []).map((item) =>
            item.clientTempId === clientTempId ? { ...item, deliveryState: "failed" } : item,
          ),
        },
      }));
    }
  },

  async syncMissedMessages(channelId) {
    const existing = get().messagesByChannel[channelId] ?? [];
    const last = [...existing]
      .reverse()
      .find((item) => item.id && !item.id.startsWith("temp-") && item.deliveryState !== "failed");
    if (!last) return;
    try {
      const page = await api.listMessages(channelId, { after: last.id, limit: 50 });
      if (page.messages.length === 0) return;
      set((state) => {
        const current = state.messagesByChannel[channelId] ?? [];
        const seen = new Set(current.map((item) => item.id));
        const merged = [
          ...current,
          ...page.messages
            .map((item) => normalizeMessageForStore(item))
            .filter((item) => !seen.has(item.id)),
        ];
        return {
          messagesByChannel: { ...state.messagesByChannel, [channelId]: merged },
        };
      });
    } catch {
      /* ignore sync failures */
    }
  },

  async editMessage(messageId, content) {
    try {
      const message = Object.values(get().messagesByChannel)
        .flat()
        .find((item) => item.id === messageId);
      await api.updateMessage(messageId, content, message?.version ?? 1);
      // The message:updated broadcast will reconcile local state.
    } catch (err) {
      set({ error: toMessage(err) });
    }
  },

  async deleteMessage(messageId) {
    try {
      await api.deleteMessage(messageId);
    } catch (err) {
      set({ error: toMessage(err) });
    }
  },

  setQuoteTargets(channelId, messageIds) {
    set((state) => ({
      quoteIdsByChannel: {
        ...state.quoteIdsByChannel,
        [channelId]: messageIds.slice(0, LIMITS.MESSAGE_MULTI_SELECT_LIMIT),
      },
    }));
  },

  clearQuoteTargets(channelId) {
    set((state) => ({
      quoteIdsByChannel: { ...state.quoteIdsByChannel, [channelId]: [] },
    }));
  },

  enterSelectionMode(messageIds = []) {
    set({
      selectionMode: true,
      selectedMessageIds: messageIds.slice(0, LIMITS.MESSAGE_MULTI_SELECT_LIMIT),
    });
  },

  exitSelectionMode() {
    set({ selectionMode: false, selectedMessageIds: [] });
  },

  toggleSelectedMessage(messageId) {
    set((state) => {
      const has = state.selectedMessageIds.includes(messageId);
      const next = has
        ? state.selectedMessageIds.filter((id) => id !== messageId)
        : [...state.selectedMessageIds, messageId].slice(0, LIMITS.MESSAGE_MULTI_SELECT_LIMIT);
      return { selectedMessageIds: next, selectionMode: next.length > 0 };
    });
  },

  openForwardPicker(messageIds) {
    set({ forwardMessageIds: messageIds });
  },

  closeForwardPicker() {
    set({ forwardMessageIds: null });
  },

  async forwardSelectedMessages(destinationChannelIds) {
    const messageIds = get().forwardMessageIds ?? get().selectedMessageIds;
    if (messageIds.length === 0 || destinationChannelIds.length === 0) return;
    try {
      await api.forwardChannelMessages({
        messageIds,
        destinationChannelIds,
        withAttribution: true,
      });
    } catch (err) {
      set({ error: toMessage(err) });
    }
  },

  async pinMessage(messageId) {
    try {
      await api.pinChannelMessage(messageId);
      set((state) => ({
        messagesByChannel: patchMessageFlag(state.messagesByChannel, messageId, {
          pinnedByMe: true,
        }),
      }));
    } catch (err) {
      set({ error: toMessage(err) });
    }
  },

  async unpinMessage(messageId) {
    try {
      await api.unpinChannelMessage(messageId);
      set((state) => ({
        messagesByChannel: patchMessageFlag(state.messagesByChannel, messageId, {
          pinnedByMe: false,
        }),
      }));
    } catch (err) {
      set({ error: toMessage(err) });
    }
  },

  async saveMessage(messageId) {
    try {
      await api.saveChannelMessage(messageId);
      set((state) => ({
        messagesByChannel: patchMessageFlag(state.messagesByChannel, messageId, {
          savedByMe: true,
        }),
      }));
    } catch (err) {
      set({ error: toMessage(err) });
    }
  },

  async unsaveMessage(messageId) {
    try {
      await api.unsaveChannelMessage(messageId);
      set((state) => ({
        messagesByChannel: patchMessageFlag(state.messagesByChannel, messageId, {
          savedByMe: false,
        }),
      }));
    } catch (err) {
      set({ error: toMessage(err) });
    }
  },

  setPinnedPanelOpen(open) {
    set({ pinnedPanelOpen: open, favoritesPanelOpen: open ? false : get().favoritesPanelOpen });
  },

  setFavoritesPanelOpen(open) {
    set({ favoritesPanelOpen: open, pinnedPanelOpen: open ? false : get().pinnedPanelOpen });
  },

  async jumpToMessage(channelId, messageId) {
    if (get().activeChannelId !== channelId) {
      await get().selectChannel(channelId);
    }
    const existing = (get().messagesByChannel[channelId] ?? []).some(
      (item) => item.id === messageId,
    );
    if (!existing) {
      try {
        const page = await api.listMessages(channelId, {
          around: messageId,
          limit: LIMITS.MESSAGE_PAGE_SIZE,
        });
        set((state) => ({
          messagesByChannel: {
            ...state.messagesByChannel,
            [channelId]: page.messages.map(normalizeMessageForStore),
          },
          hasMoreByChannel: { ...state.hasMoreByChannel, [channelId]: page.hasMore },
          historyWindowByChannel: { ...state.historyWindowByChannel, [channelId]: true },
        }));
      } catch (err) {
        // Deleted messages and thread replies are not in the channel timeline: stay put quietly.
        if (!(err instanceof ApiError && err.status === 404)) set({ error: toMessage(err) });
        return;
      }
    }
    requestAnimationFrame(() => {
      document
        .querySelector(`[data-message-id="${messageId}"]`)
        ?.scrollIntoView({ block: "center", behavior: "smooth" });
    });
  },

  async jumpToLatest(channelId) {
    if (!get().historyWindowByChannel[channelId]) return;
    try {
      const page = await api.listMessages(channelId, { limit: LIMITS.MESSAGE_PAGE_SIZE });
      set((state) => ({
        messagesByChannel: {
          ...state.messagesByChannel,
          [channelId]: page.messages.map(normalizeMessageForStore),
        },
        hasMoreByChannel: { ...state.hasMoreByChannel, [channelId]: page.hasMore },
        historyWindowByChannel: { ...state.historyWindowByChannel, [channelId]: false },
      }));
    } catch (err) {
      set({ error: toMessage(err) });
    }
  },

  async createChannel(input) {
    const workspaceId = get().activeWorkspaceId;
    if (!workspaceId) return null;
    try {
      const channel = await api.createChannel(workspaceId, input);
      set((state) => ({ channels: [...state.channels, channel] }));
      await get().selectChannel(channel.id);
      return channel;
    } catch (err) {
      set({ error: toMessage(err) });
      return null;
    }
  },

  async createWorkspace(name) {
    try {
      const workspace = await api.createWorkspace({ name });
      set((state) => ({ workspaces: [...state.workspaces, workspace] }));
      await get().selectWorkspace(workspace.id);
      return workspace;
    } catch (err) {
      set({ error: toMessage(err) });
      return null;
    }
  },

  reset() {
    const activeChannelId = get().activeChannelId;
    if (activeChannelId) {
      socketManager.leaveChannel(activeChannelId);
    }
    set({ ...initialState });
  },
}));

function toMessage(err: unknown): string {
  return getUserFacingErrorMessage(err, "workspace");
}
