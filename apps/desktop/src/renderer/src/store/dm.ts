import {
  type DisplayPresenceStatus,
  DM_LIMITS,
  type DmCapabilitiesDTO,
  type DmConversationDetailDTO,
  type DmConversationListItemDTO,
  type DmMessageDTO,
  type DmReactionDTO,
  type DmTypingDTO,
  type ListDmConversationsQuery,
  SOCKET_EVENTS,
} from "@orrbit/shared";
import { create } from "zustand";
import { ApiError, api } from "../lib/api.js";
import {
  isConversationListDto,
  parseGroupMemberEventPayload,
  userDisplayName,
} from "../lib/dm-group-helpers.js";
import {
  dropCachedRows,
  keepDmMessage,
  latestKept,
  readCachedRows,
  writeCachedRows,
} from "../lib/local-cache.js";
import { offlineAccountId } from "../lib/offline-account.js";
import { type OutboxEvent, outbox } from "../lib/outbox.js";
import { forgetDropped, reconcileWithLatestPage } from "../lib/reconcile-page.js";
import { socketManager } from "../lib/socket.js";
import { getUserFacingErrorMessage } from "../lib/user-facing-error.js";
import { useAuthStore } from "./auth.js";
import { mergeDmMessages, shouldIncrementDmUnread } from "./dm-realtime-core.js";
import { useUiStore } from "./ui.js";

export { dmConversationTitle } from "../lib/dm-group-helpers.js";

export type DmFilter = ListDmConversationsQuery["filter"];

export interface DmTypingUser {
  userId: string;
  displayName: string;
}

interface QueuedDmSend {
  conversationId: string;
  content: string;
  replyToMessageId: string | null;
  parentId: string | null;
  quotedMessageIds: string[];
  clientMessageId: string;
  attachmentIds: string[];
  attachmentSpoilers: boolean[];
  captions?: Array<string | null>;
  temporary?: import("@orrbit/shared").TemporaryPolicyInput;
}

interface DmState {
  conversations: DmConversationListItemDTO[];
  activeConversationId: string | null;
  activeDetail: DmConversationDetailDTO | null;
  messagesByConversation: Record<string, DmMessageDTO[]>;
  hasMoreByConversation: Record<string, boolean>;
  filter: DmFilter;
  draftsByConversation: Record<
    string,
    {
      content: string;
      replyToMessageId: string | null;
      quotedMessageIds?: string[];
      attachmentPlaceholders?: Array<{
        id: string;
        name: string;
        size: number;
        type: string;
        missing?: boolean;
      }>;
    }
  >;
  replyTargetByConversation: Record<string, DmMessageDTO | null>;
  quoteIdsByConversation: Record<string, string[]>;
  typingByConversation: Record<string, DmTypingUser[]>;
  sendQueueByUserId: Record<string, QueuedDmSend[]>;
  loadingConversations: boolean;
  loadingMessages: boolean;
  loadingOlder: boolean;
  error: string | null;
  capabilities: DmCapabilitiesDTO | null;
  selectionMode: boolean;
  selectedMessageIds: string[];
  editingMessageId: string | null;
  activeThreadRootId: string | null;
  activeThreadRoot: DmMessageDTO | null;
  threadRepliesByRoot: Record<string, DmMessageDTO[]>;
  loadingThread: boolean;
  requestGenerations: Record<string, number>;
  forwardMessageIds: string[] | null;
  pinnedPanelOpen: boolean;
  favoritesPanelOpen: boolean;
  contentPanelOpen: boolean;
  groupDetailsOpen: boolean;

  attachRealtime: () => () => void;
  loadConversations: (filter?: DmFilter) => Promise<void>;
  setFilter: (filter: DmFilter) => Promise<void>;
  openConversation: (conversationId: string) => Promise<void>;
  resolveOrCreateDirect: (userId: string) => Promise<string | null>;
  createGroup: (input: { memberIds: string[]; name?: string }) => Promise<string | null>;
  updateGroup: (conversationId: string, input: { name?: string | null }) => Promise<boolean>;
  addGroupMember: (conversationId: string, userId: string) => Promise<boolean>;
  removeGroupMember: (conversationId: string, userId: string) => Promise<boolean>;
  leaveGroup: (conversationId: string) => Promise<boolean>;
  transferOwnership: (conversationId: string, userId: string) => Promise<boolean>;
  uploadGroupIcon: (conversationId: string, file: File) => Promise<boolean>;
  removeGroupIcon: (conversationId: string) => Promise<boolean>;
  refreshConversation: (conversationId: string) => Promise<void>;
  setGroupDetailsOpen: (open: boolean) => void;
  sendMessage: (
    conversationId: string,
    input: {
      content: string;
      replyToMessageId?: string | null;
      parentId?: string | null;
      quotedMessageIds?: string[];
      attachmentIds?: string[];
      localAttachmentIds?: string[];
      attachmentSpoilers?: boolean[];
      captions?: Array<string | null>;
      temporary?: import("@orrbit/shared").TemporaryPolicyInput;
    },
  ) => void;
  retryMessage: (conversationId: string, clientMessageId: string) => void;
  cancelPendingMessage: (clientMessageId: string) => void;
  editQueuedMessage: (clientMessageId: string, content: string) => void;
  applyOutboxEvent: (event: OutboxEvent) => void;
  syncMissedMessages: (after?: string) => Promise<void>;
  reconcileMessage: (conversationId: string, messageId: string) => Promise<void>;
  restoreSubscriptions: () => Promise<void>;
  setDraft: (
    conversationId: string,
    content: string,
    replyToMessageId?: string | null,
    attachmentPlaceholders?: Array<{
      id: string;
      name: string;
      size: number;
      type: string;
      missing?: boolean;
    }>,
    quotedMessageIds?: string[],
  ) => void;
  setReplyTarget: (conversationId: string, message: DmMessageDTO | null) => void;
  setQuoteTargets: (conversationId: string, messageIds: string[]) => void;
  clearQuoteTargets: (conversationId: string) => void;
  typingStart: (conversationId: string) => void;
  typingStop: (conversationId: string) => void;
  markRead: (conversationId: string, lastReadMessageId: string) => Promise<void>;
  loadOlderMessages: (conversationId: string) => Promise<void>;
  toggleReaction: (conversationId: string, messageId: string, emoji: string) => Promise<void>;
  editMessage: (messageId: string, content: string) => Promise<"ok" | "conflict" | "error">;
  deleteMessage: (messageId: string, forEveryone?: boolean) => Promise<void>;
  startEditingMessage: (messageId: string | null) => void;
  enterSelectionMode: (messageIds?: string[]) => void;
  exitSelectionMode: () => void;
  toggleSelectedMessage: (messageId: string) => void;
  openForwardPicker: (messageIds: string[]) => void;
  closeForwardPicker: () => void;
  forwardSelectedMessages: (destinationConversationIds: string[]) => Promise<void>;
  pinMessage: (messageId: string) => Promise<void>;
  unpinMessage: (messageId: string) => Promise<void>;
  saveMessage: (messageId: string) => Promise<void>;
  unsaveMessage: (messageId: string) => Promise<void>;
  updatePeerPresence: (userId: string, status: DisplayPresenceStatus) => void;
  setPinnedPanelOpen: (open: boolean) => void;
  setFavoritesPanelOpen: (open: boolean) => void;
  setContentPanelOpen: (open: boolean) => void;
  openThread: (messageId: string) => Promise<void>;
  closeThread: () => void;
  jumpToMessage: (conversationId: string, messageId: string) => Promise<void>;
  loadCapabilities: () => Promise<void>;
  flushSendQueue: () => void;
  reset: () => void;
}

const DRAFT_DEBOUNCE_MS = 500;

const draftTimers = new Map<string, ReturnType<typeof setTimeout>>();

const initialState = {
  conversations: [] as DmConversationListItemDTO[],
  activeConversationId: null as string | null,
  activeDetail: null as DmConversationDetailDTO | null,
  messagesByConversation: {} as Record<string, DmMessageDTO[]>,
  hasMoreByConversation: {} as Record<string, boolean>,
  filter: "all" as DmFilter,
  draftsByConversation: {} as DmState["draftsByConversation"],
  replyTargetByConversation: {} as Record<string, DmMessageDTO | null>,
  quoteIdsByConversation: {} as Record<string, string[]>,
  typingByConversation: {} as Record<string, DmTypingUser[]>,
  sendQueueByUserId: {} as Record<string, QueuedDmSend[]>,
  loadingConversations: false,
  loadingMessages: false,
  loadingOlder: false,
  error: null as string | null,
  capabilities: null as DmCapabilitiesDTO | null,
  selectionMode: false,
  selectedMessageIds: [] as string[],
  editingMessageId: null as string | null,
  activeThreadRootId: null as string | null,
  activeThreadRoot: null as DmMessageDTO | null,
  threadRepliesByRoot: {} as Record<string, DmMessageDTO[]>,
  loadingThread: false,
  requestGenerations: {} as Record<string, number>,
  forwardMessageIds: null as string[] | null,
  pinnedPanelOpen: false,
  favoritesPanelOpen: false,
  contentPanelOpen: false,
  groupDetailsOpen: false,
};

function accountUserId(): string | null {
  return useAuthStore.getState().user?.id ?? null;
}

function offlineAccountScope(): string | null {
  const userId = accountUserId();
  return userId ? offlineAccountId(userId) : null;
}

function normalizeConversationListItem(item: DmConversationListItemDTO): DmConversationListItemDTO {
  return {
    ...item,
    memberPreviews: item.memberPreviews ?? [],
  };
}

function normalizeConversationDetail(detail: DmConversationDetailDTO): DmConversationDetailDTO {
  return {
    ...detail,
    memberPreviews: detail.memberPreviews ?? [],
    members: detail.members ?? [],
  };
}

function upsertConversationDetail(
  state: Pick<DmState, "conversations" | "activeDetail">,
  detail: DmConversationDetailDTO,
): Pick<DmState, "conversations" | "activeDetail"> {
  const normalized = normalizeConversationDetail(detail);
  return {
    conversations: upsertConversationList(state.conversations, normalized),
    activeDetail: state.activeDetail?.id === normalized.id ? normalized : state.activeDetail,
  };
}

function removeConversationFromState(
  state: Pick<DmState, "conversations" | "activeConversationId" | "activeDetail">,
  conversationId: string,
): Pick<DmState, "conversations" | "activeConversationId" | "activeDetail"> {
  const wasActive = state.activeConversationId === conversationId;
  if (wasActive) socketManager.leaveDm(conversationId);
  // Left or removed: this computer no longer keeps its messages to show.
  void dropCachedRows([`messages:dm:${conversationId}`]);
  return {
    conversations: state.conversations.filter((item) => item.id !== conversationId),
    activeConversationId: wasActive ? null : state.activeConversationId,
    activeDetail: wasActive ? null : state.activeDetail,
  };
}

function cachedDmRows<T>(key: string): Promise<T[] | null> {
  return readCachedRows<T>(key);
}

function normalizeDmMessage(message: DmMessageDTO): DmMessageDTO {
  return {
    ...message,
    reactions: message.reactions ?? [],
    attachments: message.attachments ?? [],
    replyTo: message.replyTo ?? null,
    sender: message.sender ?? null,
    parentId: message.parentId ?? null,
    quotations: message.quotations ?? [],
    thread: message.thread ?? null,
    forward: message.forward ?? null,
    revisionCount: message.revisionCount ?? 0,
  };
}

function upsertConversationList(
  list: DmConversationListItemDTO[],
  item: DmConversationListItemDTO,
): DmConversationListItemDTO[] {
  const normalized = normalizeConversationListItem(item);
  const without = list.filter((entry) => entry.id !== normalized.id);
  return [normalized, ...without].sort((a, b) => {
    const aPin = a.pinnedAt ? 1 : 0;
    const bPin = b.pinnedAt ? 1 : 0;
    if (aPin !== bPin) return bPin - aPin;
    const aTime = a.lastMessageAt ?? a.updatedAt;
    const bTime = b.lastMessageAt ?? b.updatedAt;
    return bTime.localeCompare(aTime);
  });
}

function toMessage(err: unknown): string {
  return getUserFacingErrorMessage(err, "conversation");
}

function saveDmRows(key: string, targetId: string, rows: unknown[]): void {
  void writeCachedRows(key, "dm", targetId, rows);
}

export const useDmStore = create<DmState>((set, get) => ({
  ...initialState,

  attachRealtime() {
    return socketManager.bindSocket("dm", (socket, generation) => {
      const isActive = () => generation === socketManager.currentGeneration;

      const upsertMessage = (message: DmMessageDTO) => {
        const normalized = normalizeDmMessage(message);
        if (normalized.parentId) {
          set((state) => {
            const rootId = normalized.parentId!;
            const existing = state.threadRepliesByRoot[rootId] ?? [];
            const next = existing.some((item) => item.id === normalized.id)
              ? existing.map((item) => (item.id === normalized.id ? normalized : item))
              : [...existing, normalized];
            return {
              threadRepliesByRoot: { ...state.threadRepliesByRoot, [rootId]: next },
            };
          });
          return;
        }
        set((state) => {
          const existing = state.messagesByConversation[normalized.conversationId] ?? [];
          return {
            messagesByConversation: {
              ...state.messagesByConversation,
              [normalized.conversationId]: mergeDmMessages(existing, [normalized]),
            },
          };
        });
      };

      const onConversationCreated = (conversation: DmConversationListItemDTO) => {
        if (!isActive()) return;
        set((state) => ({
          conversations: upsertConversationList(state.conversations, conversation),
        }));
      };

      const onConversationUpdated = (conversation: DmConversationListItemDTO) => {
        if (!isActive()) return;
        set((state) => ({
          conversations: upsertConversationList(state.conversations, conversation),
          activeDetail:
            state.activeDetail?.id === conversation.id
              ? { ...state.activeDetail, ...conversation }
              : state.activeDetail,
        }));
      };

      const onMessageCreated = (message: DmMessageDTO) => {
        if (!isActive()) return;
        const wasPresent = (get().messagesByConversation[message.conversationId] ?? []).some(
          (item) => item.id === message.id,
        );
        upsertMessage(message);
        set((state) => {
          const preview = message.deletedAt
            ? null
            : {
                id: message.id,
                content: message.content,
                senderId: message.senderId,
                createdAt: message.createdAt,
                isDraft: false,
              };
          const existing = state.conversations.find((item) => item.id === message.conversationId);
          if (!existing) return state;
          const isOwn = message.senderId === accountUserId();
          const isActiveConv = state.activeConversationId === message.conversationId;
          return {
            conversations: upsertConversationList(state.conversations, {
              ...existing,
              lastMessage: preview,
              lastMessageAt: message.createdAt,
              draftPreview: isOwn ? null : existing.draftPreview,
              unreadCount: shouldIncrementDmUnread({
                isOwn,
                isActive: isActiveConv,
                wasPresent,
              })
                ? existing.unreadCount + 1
                : existing.unreadCount,
              updatedAt: message.createdAt,
            }),
          };
        });
      };

      const onMessageUpdated = (message: DmMessageDTO) => {
        if (!isActive()) return;
        const normalized = normalizeDmMessage(message);
        set((state) => {
          const existing = state.messagesByConversation[normalized.conversationId];
          if (!existing) return state;
          return {
            messagesByConversation: {
              ...state.messagesByConversation,
              [normalized.conversationId]: existing.map((item) =>
                item.id === normalized.id ? normalized : item,
              ),
            },
          };
        });
      };

      const onMessageDeleted = (payload: {
        conversationId?: string;
        messageId: string;
        forEveryone?: boolean;
        userId?: string;
      }) => {
        if (!isActive()) return;
        set((state) => {
          const conversationId =
            payload.conversationId ??
            Object.keys(state.messagesByConversation).find((id) =>
              (state.messagesByConversation[id] ?? []).some(
                (item) => item.id === payload.messageId,
              ),
            );
          if (!conversationId) return state;
          const existing = state.messagesByConversation[conversationId];
          if (!existing) return state;
          const hideOnlyForMe = payload.forEveryone === false && payload.userId === accountUserId();
          return {
            messagesByConversation: {
              ...state.messagesByConversation,
              [conversationId]: existing.map((item) =>
                item.id === payload.messageId
                  ? hideOnlyForMe
                    ? { ...item, hiddenForMe: true }
                    : {
                        ...item,
                        deletedAt: item.deletedAt ?? new Date().toISOString(),
                        deletedForEveryone: payload.forEveryone ?? true,
                        content: "",
                      }
                  : item,
              ),
            },
          };
        });
      };

      const onReactionUpdated = (payload: { messageId: string; reactions: DmReactionDTO[] }) => {
        if (!isActive()) return;
        set((state) => {
          const conversationId = Object.keys(state.messagesByConversation).find((id) =>
            (state.messagesByConversation[id] ?? []).some((item) => item.id === payload.messageId),
          );
          if (!conversationId) return state;
          return {
            messagesByConversation: {
              ...state.messagesByConversation,
              [conversationId]: (state.messagesByConversation[conversationId] ?? []).map((item) =>
                item.id === payload.messageId ? { ...item, reactions: payload.reactions } : item,
              ),
            },
          };
        });
      };

      const onReadState = (payload: {
        conversationId: string;
        userId: string;
        lastReadMessageId?: string;
      }) => {
        if (!isActive()) return;
        if (payload.userId !== accountUserId()) return;
        set((state) => ({
          conversations: state.conversations.map((item) =>
            item.id === payload.conversationId
              ? { ...item, unreadCount: 0, importantUnreadCount: 0 }
              : item,
          ),
        }));
      };

      const applyTyping = (payload: DmTypingDTO) => {
        if (!isActive()) return;
        const selfId = accountUserId();
        const detail = get().activeDetail;
        const listItem = get().conversations.find((item) => item.id === payload.conversationId);
        const members = detail?.id === payload.conversationId ? detail.members : [];
        const previews =
          detail?.id === payload.conversationId
            ? detail.members.map((member) => member.user)
            : (listItem?.memberPreviews ?? []);
        set((state) => ({
          typingByConversation: {
            ...state.typingByConversation,
            [payload.conversationId]: (payload.userIds ?? [])
              .filter((userId) => userId !== selfId)
              .map((userId) => {
                const member = members.find((item) => item.userId === userId);
                const preview = previews.find((user) => user.id === userId);
                const user = member?.user ?? preview;
                return {
                  userId,
                  displayName: userDisplayName(user) || "Someone",
                };
              }),
          },
        }));
      };

      const onGroupUpdated = (payload: unknown) => {
        if (!isActive()) return;
        if (isConversationListDto(payload)) {
          onConversationUpdated(payload);
          return;
        }
        const partial = payload as { conversationId?: string };
        if (partial.conversationId) void get().refreshConversation(partial.conversationId);
      };

      const onGroupMemberAdded = (payload: unknown) => {
        if (!isActive()) return;
        if (isConversationListDto(payload)) {
          onConversationUpdated(payload);
          return;
        }
        const event = parseGroupMemberEventPayload(payload);
        if (event?.conversationId) void get().refreshConversation(event.conversationId);
      };

      const onGroupMemberRemoved = (payload: unknown) => {
        if (!isActive()) return;
        if (isConversationListDto(payload)) {
          onConversationUpdated(payload);
          return;
        }
        const event = parseGroupMemberEventPayload(payload);
        if (!event?.conversationId) return;
        if (event.userId === accountUserId()) {
          set((state) => ({
            ...removeConversationFromState(state, event.conversationId),
            groupDetailsOpen: false,
          }));
          return;
        }
        void get().refreshConversation(event.conversationId);
      };

      const onRequestEvent = () => {
        if (!isActive()) return;
        void get().loadConversations(get().filter);
      };

      const onRelationshipUpdated = (payload: { peerId?: string; userId?: string }) => {
        if (!isActive()) return;
        void get().loadConversations(get().filter);
        void import("./userProfile.js").then(({ useUserProfileStore }) => {
          const profile = useUserProfileStore.getState();
          if (profile.userId !== (payload.peerId ?? payload.userId)) return;
          void profile.refreshCompact();
          void profile.refreshFull();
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
        void import("./presence.js").then(({ usePresenceStore }) => {
          usePresenceStore.getState().applyPresenceEvent(payload);
        });
      };

      const onMediaAttachmentUpdated = (payload: {
        attachment: import("@orrbit/shared").MediaAttachmentDTO;
        dmMessageIds: string[];
        conversationId: string | null;
      }) => {
        if (!isActive()) return;
        const messageIds = new Set(payload.dmMessageIds ?? []);
        set((state) => {
          const next = { ...state.messagesByConversation };
          let changed = false;
          for (const [conversationId, messages] of Object.entries(next)) {
            if (payload.conversationId && conversationId !== payload.conversationId) {
              continue;
            }
            const updated = messages.map((message) => {
              if (messageIds.size > 0 && !messageIds.has(message.id)) {
                if (!(message.attachments ?? []).some((a) => a.id === payload.attachment.id)) {
                  return message;
                }
              }
              const attachments = (message.attachments ?? []).map((attachment) =>
                attachment.id === payload.attachment.id
                  ? {
                      ...payload.attachment,
                      sortOrder: attachment.sortOrder,
                      caption: attachment.caption,
                    }
                  : attachment,
              );
              if (attachments === message.attachments) return message;
              changed = true;
              return { ...message, attachments };
            });
            next[conversationId] = updated;
          }
          return changed ? { messagesByConversation: next } : state;
        });
      };

      socket.on(SOCKET_EVENTS.DM_CONVERSATION_CREATED, onConversationCreated);
      socket.on(SOCKET_EVENTS.DM_CONVERSATION_UPDATED, onConversationUpdated);
      socket.on(SOCKET_EVENTS.DM_MESSAGE_CREATED, onMessageCreated);
      socket.on(SOCKET_EVENTS.DM_MESSAGE_UPDATED, onMessageUpdated);
      socket.on(SOCKET_EVENTS.DM_MESSAGE_DELETED, onMessageDeleted);
      socket.on(SOCKET_EVENTS.DM_REACTION_UPDATED, onReactionUpdated);
      socket.on(SOCKET_EVENTS.DM_READ_STATE_UPDATED, onReadState);
      socket.on(SOCKET_EVENTS.DM_TYPING_STARTED, applyTyping);
      socket.on(SOCKET_EVENTS.DM_TYPING_STOPPED, applyTyping);
      socket.on(SOCKET_EVENTS.DM_REQUEST_CREATED, onRequestEvent);
      socket.on(SOCKET_EVENTS.DM_REQUEST_ACCEPTED, onRequestEvent);
      socket.on(SOCKET_EVENTS.DM_REQUEST_DECLINED, onRequestEvent);
      socket.on(SOCKET_EVENTS.DM_RELATIONSHIP_UPDATED, onRelationshipUpdated);
      socket.on(SOCKET_EVENTS.DM_CONTACT_UPDATED, onRelationshipUpdated);
      socket.on(SOCKET_EVENTS.DM_BLOCK_UPDATED, onRelationshipUpdated);
      socket.on(SOCKET_EVENTS.DM_GROUP_UPDATED, onGroupUpdated);
      socket.on(SOCKET_EVENTS.DM_GROUP_MEMBER_ADDED, onGroupMemberAdded);
      socket.on(SOCKET_EVENTS.DM_GROUP_MEMBER_REMOVED, onGroupMemberRemoved);
      socket.on(SOCKET_EVENTS.MEDIA_ATTACHMENT_UPDATED, onMediaAttachmentUpdated);
      socket.on(SOCKET_EVENTS.PRESENCE_UPDATED, onPresence);

      const onPinUpdated = (payload: { messageId: string; pinned: boolean }) => {
        if (!isActive()) return;
        set((state) => {
          const next = { ...state.messagesByConversation };
          for (const [cid, messages] of Object.entries(next)) {
            next[cid] = messages.map((item) =>
              item.id === payload.messageId
                ? { ...item, pinnedByMe: payload.pinned ? true : false }
                : item,
            );
          }
          return { messagesByConversation: next };
        });
      };

      const onSaveUpdated = (payload: { messageId: string; saved: boolean }) => {
        if (!isActive()) return;
        set((state) => {
          const next = { ...state.messagesByConversation };
          for (const [cid, messages] of Object.entries(next)) {
            next[cid] = messages.map((item) =>
              item.id === payload.messageId ? { ...item, savedByMe: payload.saved } : item,
            );
          }
          return { messagesByConversation: next };
        });
      };

      const onThreadSummary = (payload: {
        rootMessageId: string;
        replyCount: number;
        lastReplyAt: string | null;
      }) => {
        if (!isActive()) return;
        set((state) => {
          const next = { ...state.messagesByConversation };
          for (const [cid, messages] of Object.entries(next)) {
            next[cid] = messages.map((item) =>
              item.id === payload.rootMessageId
                ? {
                    ...item,
                    thread: {
                      replyCount: payload.replyCount,
                      lastReplyAt: payload.lastReplyAt,
                      followedByMe: item.thread?.followedByMe ?? true,
                    },
                  }
                : item,
            );
          }
          const root =
            state.activeThreadRoot?.id === payload.rootMessageId
              ? {
                  ...state.activeThreadRoot,
                  thread: {
                    replyCount: payload.replyCount,
                    lastReplyAt: payload.lastReplyAt,
                    followedByMe: state.activeThreadRoot.thread?.followedByMe ?? true,
                  },
                }
              : state.activeThreadRoot;
          return { messagesByConversation: next, activeThreadRoot: root };
        });
      };

      const onThreadReply = (payload: { rootMessageId: string; message: DmMessageDTO }) => {
        if (!isActive()) return;
        upsertMessage({ ...payload.message, parentId: payload.rootMessageId });
      };

      socket.on(SOCKET_EVENTS.DM_PIN_UPDATED, onPinUpdated);
      socket.on(SOCKET_EVENTS.DM_SAVE_UPDATED, onSaveUpdated);
      socket.on(SOCKET_EVENTS.DM_THREAD_SUMMARY_UPDATED, onThreadSummary);
      socket.on(SOCKET_EVENTS.DM_THREAD_REPLY_CREATED, onThreadReply);

      return () => {
        socket.off(SOCKET_EVENTS.DM_CONVERSATION_CREATED, onConversationCreated);
        socket.off(SOCKET_EVENTS.DM_CONVERSATION_UPDATED, onConversationUpdated);
        socket.off(SOCKET_EVENTS.DM_MESSAGE_CREATED, onMessageCreated);
        socket.off(SOCKET_EVENTS.DM_MESSAGE_UPDATED, onMessageUpdated);
        socket.off(SOCKET_EVENTS.DM_MESSAGE_DELETED, onMessageDeleted);
        socket.off(SOCKET_EVENTS.DM_REACTION_UPDATED, onReactionUpdated);
        socket.off(SOCKET_EVENTS.DM_READ_STATE_UPDATED, onReadState);
        socket.off(SOCKET_EVENTS.DM_TYPING_STARTED, applyTyping);
        socket.off(SOCKET_EVENTS.DM_TYPING_STOPPED, applyTyping);
        socket.off(SOCKET_EVENTS.DM_REQUEST_CREATED, onRequestEvent);
        socket.off(SOCKET_EVENTS.DM_REQUEST_ACCEPTED, onRequestEvent);
        socket.off(SOCKET_EVENTS.DM_REQUEST_DECLINED, onRequestEvent);
        socket.off(SOCKET_EVENTS.DM_RELATIONSHIP_UPDATED, onRelationshipUpdated);
        socket.off(SOCKET_EVENTS.DM_CONTACT_UPDATED, onRelationshipUpdated);
        socket.off(SOCKET_EVENTS.DM_BLOCK_UPDATED, onRelationshipUpdated);
        socket.off(SOCKET_EVENTS.DM_GROUP_UPDATED, onGroupUpdated);
        socket.off(SOCKET_EVENTS.DM_GROUP_MEMBER_ADDED, onGroupMemberAdded);
        socket.off(SOCKET_EVENTS.DM_GROUP_MEMBER_REMOVED, onGroupMemberRemoved);
        socket.off(SOCKET_EVENTS.MEDIA_ATTACHMENT_UPDATED, onMediaAttachmentUpdated);
        socket.off(SOCKET_EVENTS.PRESENCE_UPDATED, onPresence);
        socket.off(SOCKET_EVENTS.DM_PIN_UPDATED, onPinUpdated);
        socket.off(SOCKET_EVENTS.DM_SAVE_UPDATED, onSaveUpdated);
        socket.off(SOCKET_EVENTS.DM_THREAD_SUMMARY_UPDATED, onThreadSummary);
        socket.off(SOCKET_EVENTS.DM_THREAD_REPLY_CREATED, onThreadReply);
      };
    });
  },

  async loadCapabilities() {
    try {
      const capabilities = await api.getDmCapabilities();
      set({ capabilities });
    } catch {
      /* optional */
    }
  },

  async loadConversations(filter) {
    const nextFilter = filter ?? get().filter;
    set({ loadingConversations: true, error: null, filter: nextFilter });
    if (get().conversations.length === 0) {
      // Show the list this computer kept at once; the server's answer replaces it.
      const kept = await cachedDmRows<DmConversationListItemDTO>(`navigation:dm:${nextFilter}`);
      if (kept?.length && get().conversations.length === 0 && get().filter === nextFilter) {
        set({ conversations: kept.map(normalizeConversationListItem) });
      }
    }
    try {
      if (!get().capabilities) void get().loadCapabilities();
      const page = await api.listDmConversations({ filter: nextFilter });
      const conversations = page.conversations.map(normalizeConversationListItem);
      set({ conversations, loadingConversations: false });
      const accountId = accountUserId();
      if (accountId) {
        saveDmRows(`navigation:dm:${nextFilter}`, accountId, conversations);
      }
    } catch (err) {
      const conversations = (
        (await cachedDmRows<DmConversationListItemDTO>(`navigation:dm:${nextFilter}`)) ?? []
      ).map(normalizeConversationListItem);
      set({
        conversations,
        loadingConversations: false,
        error: conversations.length ? null : toMessage(err),
      });
    }
  },

  async setFilter(filter) {
    await get().loadConversations(filter);
  },

  async openConversation(conversationId) {
    const previous = get().activeConversationId;
    if (previous && previous !== conversationId) {
      socketManager.leaveDm(previous);
    }

    const nextGen = (get().requestGenerations[conversationId] ?? 0) + 1;
    set((state) => ({
      activeConversationId: conversationId,
      requestGenerations: {
        ...state.requestGenerations,
        [conversationId]: nextGen,
      },
    }));
    useUiStore.getState().selectDm(conversationId);
    socketManager.joinDm(conversationId);

    // The kept page is read alongside the draft: both come from this computer.
    const keptPage = cachedDmRows<unknown>(`messages:dm:${conversationId}`).catch(() => null);
    const uid = offlineAccountScope();
    if (uid) {
      const local = await window.orrbit.offline.load(uid).catch(() => null);
      const draft = local?.drafts.find((item) => item.key === `dm:${conversationId}`);
      if (
        draft &&
        !local?.outbox.some(
          (item) =>
            item.kind === "dm" &&
            item.targetId === conversationId &&
            item.payload.content === draft.content &&
            item.state !== "cancelled",
        )
      ) {
        set((state) => ({
          draftsByConversation: {
            ...state.draftsByConversation,
            [conversationId]: {
              content: draft.content,
              replyToMessageId: draft.replyToMessageId ?? null,
              quotedMessageIds: draft.quotedMessageIds ?? [],
              attachmentPlaceholders: draft.attachmentPlaceholders ?? [],
            },
          },
          quoteIdsByConversation: {
            ...state.quoteIdsByConversation,
            [conversationId]: draft.quotedMessageIds ?? [],
          },
        }));
      }
    }
    const cached = await keptPage;
    if (cached?.length) {
      const [detail, ...messages] = cached as [DmConversationDetailDTO, ...DmMessageDTO[]];
      if (detail?.id === conversationId && messages.length > 0) {
        set((state) => {
          if (state.requestGenerations[conversationId] !== nextGen) return state;
          const existing = state.messagesByConversation[conversationId] ?? [];
          const merged = mergeDmMessages(existing, messages.map(normalizeDmMessage));
          const isCurrentlyActive = state.activeConversationId === conversationId;
          return {
            activeDetail: isCurrentlyActive ? detail : state.activeDetail,
            loadingMessages: isCurrentlyActive ? false : state.loadingMessages,
            messagesByConversation: {
              ...state.messagesByConversation,
              [conversationId]: merged,
            },
          };
        });
      }
    }

    const hasExistingMessages = Boolean(get().messagesByConversation[conversationId]?.length);
    set({ loadingMessages: !hasExistingMessages, error: null });

    try {
      const [detail, page, draft] = await Promise.all([
        api.getDmConversation(conversationId),
        api.listDmMessages(conversationId, { limit: DM_LIMITS.MESSAGE_PAGE_SIZE }),
        api.getDmDraft(conversationId).catch(() => null),
      ]);

      set((state) => {
        if (state.requestGenerations[conversationId] !== nextGen) {
          return state;
        }

        // Messages deleted or hidden while the app was closed go (the kept copy still had them).
        const shown = state.messagesByConversation[conversationId] ?? [];
        const existing = reconcileWithLatestPage(shown, page.messages, page.hasMore, {
          pending: (item) =>
            item.id.startsWith("temp-") ||
            item.deliveryState === "pending" ||
            item.deliveryState === "failed",
          outsidePage: (item) => Boolean(item.parentId),
        });
        forgetDropped(shown, existing);
        const mergedMessages = mergeDmMessages(existing, page.messages.map(normalizeDmMessage));

        const localDraft = state.draftsByConversation[conversationId];
        const draftsPatch =
          draft &&
          !localDraft?.content &&
          !localDraft?.replyToMessageId &&
          !(localDraft?.quotedMessageIds?.length ?? 0) &&
          !(localDraft?.attachmentPlaceholders?.length ?? 0)
            ? {
                ...state.draftsByConversation,
                [conversationId]: {
                  content: draft.content,
                  replyToMessageId: draft.replyToMessageId,
                },
              }
            : state.draftsByConversation;

        const isCurrentlyActive = state.activeConversationId === conversationId;

        return {
          activeDetail: isCurrentlyActive ? detail : state.activeDetail,
          loadingMessages: isCurrentlyActive ? false : state.loadingMessages,
          messagesByConversation: {
            ...state.messagesByConversation,
            [conversationId]: mergedMessages,
          },
          hasMoreByConversation: {
            ...state.hasMoreByConversation,
            [conversationId]: page.hasMore,
          },
          draftsByConversation: draftsPatch,
          conversations: upsertConversationList(state.conversations, detail),
        };
      });

      const finalMessages = get().messagesByConversation[conversationId] ?? [];
      const latest = latestKept(finalMessages, keepDmMessage);
      if (latest.length > 0) {
        saveDmRows(`messages:dm:${conversationId}`, conversationId, [detail, ...latest]);
      }

      if (get().activeConversationId === conversationId) {
        const last = finalMessages[finalMessages.length - 1];
        if (last && !last.id.startsWith("temp-")) {
          void get().markRead(conversationId, last.id);
        }
      }
    } catch (err) {
      set((state) => {
        if (state.requestGenerations[conversationId] !== nextGen) return state;
        const current = state.messagesByConversation[conversationId] ?? [];
        const isCurrentlyActive = state.activeConversationId === conversationId;
        return {
          loadingMessages: isCurrentlyActive ? false : state.loadingMessages,
          error: current.length ? null : toMessage(err),
        };
      });
    }
  },

  async resolveOrCreateDirect(userId) {
    try {
      const detail = await api.resolveOrCreateDirectDm(userId);
      set((state) => ({
        conversations: upsertConversationList(state.conversations, detail),
        activeDetail: detail,
      }));
      await get().openConversation(detail.id);
      return detail.id;
    } catch (err) {
      set({ error: toMessage(err) });
      return null;
    }
  },

  async createGroup(input) {
    try {
      const detail = await api.createDmGroup({
        memberIds: input.memberIds,
        name: input.name?.trim() || undefined,
      });
      set((state) => upsertConversationDetail(state, detail));
      await get().openConversation(detail.id);
      return detail.id;
    } catch (err) {
      set({ error: toMessage(err) });
      return null;
    }
  },

  async updateGroup(conversationId, input) {
    try {
      const detail = await api.updateDmGroup(conversationId, input);
      set((state) => upsertConversationDetail(state, detail));
      return true;
    } catch (err) {
      set({ error: toMessage(err) });
      return false;
    }
  },

  async addGroupMember(conversationId, userId) {
    try {
      const detail = await api.addDmGroupMember(conversationId, userId);
      set((state) => upsertConversationDetail(state, detail));
      return true;
    } catch (err) {
      set({ error: toMessage(err) });
      return false;
    }
  },

  async removeGroupMember(conversationId, userId) {
    try {
      const detail = await api.removeDmGroupMember(conversationId, userId);
      set((state) => upsertConversationDetail(state, detail));
      return true;
    } catch (err) {
      set({ error: toMessage(err) });
      return false;
    }
  },

  async leaveGroup(conversationId) {
    try {
      await api.leaveDmGroup(conversationId);
      set((state) => ({
        ...removeConversationFromState(state, conversationId),
        groupDetailsOpen: false,
      }));
      return true;
    } catch (err) {
      set({ error: toMessage(err) });
      return false;
    }
  },

  async transferOwnership(conversationId, userId) {
    try {
      const detail = await api.transferDmGroupOwnership(conversationId, userId);
      set((state) => upsertConversationDetail(state, detail));
      return true;
    } catch (err) {
      set({ error: toMessage(err) });
      return false;
    }
  },

  async uploadGroupIcon(conversationId, file) {
    try {
      const detail = await api.uploadDmGroupIcon(conversationId, file);
      set((state) => upsertConversationDetail(state, detail));
      return true;
    } catch (err) {
      set({ error: toMessage(err) });
      return false;
    }
  },

  async removeGroupIcon(conversationId) {
    try {
      const detail = await api.removeDmGroupIcon(conversationId);
      set((state) => upsertConversationDetail(state, detail));
      return true;
    } catch (err) {
      set({ error: toMessage(err) });
      return false;
    }
  },

  async refreshConversation(conversationId) {
    try {
      const detail = await api.getDmConversation(conversationId);
      set((state) => upsertConversationDetail(state, detail));
    } catch {
      /* ignore stale refresh failures */
    }
  },

  setGroupDetailsOpen(groupDetailsOpen) {
    set({ groupDetailsOpen });
  },

  sendMessage(conversationId, input) {
    const user = useAuthStore.getState().user;
    if (!user) return;

    const content = input.content.trim().slice(0, DM_LIMITS.MESSAGE_MAX_LENGTH);
    const attachmentIds = input.attachmentIds ?? [];
    const attachmentSpoilers = input.attachmentSpoilers ?? [];
    const captions = input.captions;
    const temporary = input.temporary;
    if (!content && attachmentIds.length === 0) return;

    const clientMessageId = `temp-${crypto.randomUUID()}`;
    const replyToMessageId = input.replyToMessageId ?? null;
    const parentId = input.parentId ?? null;
    const quotedMessageIds =
      input.quotedMessageIds ?? get().quoteIdsByConversation[conversationId] ?? [];
    const replySource =
      replyToMessageId != null
        ? (get().messagesByConversation[conversationId] ?? []).find(
            (item) => item.id === replyToMessageId,
          )
        : null;

    const optimistic: DmMessageDTO = {
      id: clientMessageId,
      conversationId,
      senderId: user.id,
      sender: {
        id: user.id,
        username: user.username ?? user.email,
        displayName: user.displayName ?? user.email,
        avatarUrl: user.avatarUrl ?? null,
        customStatus: null,
        presenceStatus: null,
        nickname: null,
      },
      type: "text",
      systemKind: null,
      content,
      replyTo: replySource
        ? {
            id: replySource.id,
            senderId: replySource.senderId,
            senderName:
              replySource.sender?.nickname ||
              replySource.sender?.displayName ||
              replySource.sender?.username ||
              "User",
            content: replySource.content,
            unavailable: Boolean(replySource.deletedAt),
          }
        : null,
      parentId,
      quotations: [],
      thread: null,
      forward: null,
      reactions: [],
      attachments: [],
      editedAt: null,
      revisionCount: 0,
      version: 1,
      deletedAt: null,
      deletedForEveryone: false,
      hiddenForMe: false,
      clientMessageId,
      sequence: String(Date.now()),
      createdAt: new Date().toISOString(),
      deliveryState: "pending",
    };

    set((state) => {
      const existing = state.messagesByConversation[conversationId] ?? [];
      const queue = state.sendQueueByUserId[user.id] ?? [];
      const threadPatch =
        parentId != null
          ? {
              threadRepliesByRoot: {
                ...state.threadRepliesByRoot,
                [parentId]: [...(state.threadRepliesByRoot[parentId] ?? []), optimistic],
              },
            }
          : {
              messagesByConversation: {
                ...state.messagesByConversation,
                [conversationId]: [...existing, optimistic],
              },
            };
      return {
        ...threadPatch,
        draftsByConversation: {
          ...state.draftsByConversation,
          [conversationId]: { content: "", replyToMessageId: null },
        },
        replyTargetByConversation: {
          ...state.replyTargetByConversation,
          [conversationId]: null,
        },
        quoteIdsByConversation: {
          ...state.quoteIdsByConversation,
          [conversationId]: [],
        },
        sendQueueByUserId: {
          ...state.sendQueueByUserId,
          [user.id]: [
            ...queue,
            {
              conversationId,
              content,
              replyToMessageId,
              parentId,
              quotedMessageIds,
              clientMessageId,
              attachmentIds,
              attachmentSpoilers,
              captions,
              temporary,
            },
          ],
        },
      };
    });

    const markFailed = () => {
      set((state) => {
        if (parentId) {
          return {
            threadRepliesByRoot: {
              ...state.threadRepliesByRoot,
              [parentId]: (state.threadRepliesByRoot[parentId] ?? []).map((item) =>
                item.clientMessageId === clientMessageId
                  ? { ...item, deliveryState: "failed" as const }
                  : item,
              ),
            },
          };
        }
        return {
          messagesByConversation: {
            ...state.messagesByConversation,
            [conversationId]: (state.messagesByConversation[conversationId] ?? []).map((item) =>
              item.clientMessageId === clientMessageId
                ? { ...item, deliveryState: "failed" as const }
                : item,
            ),
          },
        };
      });
    };

    const payload = {
      content,
      replyToMessageId,
      parentId,
      quotedMessageIds,
      attachmentIds,
      localAttachmentIds: input.localAttachmentIds,
      attachmentSpoilers,
      captions,
      temporary,
    };
    void outbox
      .enqueue({
        clientMessageId,
        kind: "dm",
        targetId: conversationId,
        payload,
        createdAt: optimistic.createdAt,
      })
      .catch(() => markFailed());
  },

  retryMessage(conversationId, clientMessageId) {
    const message = (get().messagesByConversation[conversationId] ?? []).find(
      (item) => item.clientMessageId === clientMessageId,
    );
    if (!message || message.deliveryState !== "failed") return;

    void outbox.retry(clientMessageId);
  },

  cancelPendingMessage(clientMessageId) {
    void outbox.cancel(clientMessageId);
  },

  editQueuedMessage(clientMessageId, content) {
    void outbox.edit(clientMessageId, content);
  },

  applyOutboxEvent(event) {
    const user = useAuthStore.getState().user;
    if (!user) return;
    if (event.type === "sent" && event.record.kind === "dm") {
      const persisted = normalizeDmMessage(event.message as DmMessageDTO);
      const conversationId = event.record.targetId;
      set((state) => {
        const without = (state.messagesByConversation[conversationId] ?? []).filter(
          (item) =>
            item.clientMessageId !== event.record.clientMessageId && item.id !== persisted.id,
        );
        return {
          messagesByConversation: {
            ...state.messagesByConversation,
            [conversationId]: [...without, { ...persisted, deliveryState: "sent" as const }],
          },
          sendQueueByUserId: {
            ...state.sendQueueByUserId,
            [user.id]: (state.sendQueueByUserId[user.id] ?? []).filter(
              (item) => item.clientMessageId !== event.record.clientMessageId,
            ),
          },
        };
      });
      void window.orrbit.offline.deleteDraft(event.record.accountId, `dm:${conversationId}`);
      void api
        .saveDmDraft(conversationId, { content: "", replyToMessageId: null })
        .catch(() => undefined);
      return;
    }
    const records =
      event.type === "hydrated"
        ? event.records.filter((record) => record.kind === "dm")
        : event.type === "changed" && event.record.kind === "dm"
          ? [event.record]
          : [];
    for (const record of records) {
      if (record.lastErrorCode === "MISSING_ATTACHMENT") {
        set({ error: "An attachment source file was moved or deleted." });
      }
      set((state) => {
        const existing = state.messagesByConversation[record.targetId] ?? [];
        if (record.state === "cancelled") {
          return {
            messagesByConversation: {
              ...state.messagesByConversation,
              [record.targetId]: existing.filter(
                (item) => item.clientMessageId !== record.clientMessageId,
              ),
            },
          };
        }
        const previous = existing.find((item) => item.clientMessageId === record.clientMessageId);
        const optimistic: DmMessageDTO = {
          id: record.clientMessageId,
          conversationId: record.targetId,
          senderId: user.id,
          sender: {
            id: user.id,
            username: user.username ?? user.email,
            displayName: user.displayName ?? user.email,
            avatarUrl: user.avatarUrl ?? null,
            customStatus: null,
            presenceStatus: null,
            nickname: null,
          },
          type: "text",
          systemKind: null,
          content: record.payload.content,
          replyTo: previous?.replyTo ?? null,
          parentId: record.payload.parentId ?? null,
          quotations: previous?.quotations ?? [],
          thread: null,
          forward: null,
          reactions: [],
          attachments: previous?.attachments ?? [],
          editedAt: record.updatedAt !== record.createdAt ? record.updatedAt : null,
          revisionCount: 0,
          version: previous?.version ?? 1,
          deletedAt: null,
          deletedForEveryone: false,
          hiddenForMe: false,
          clientMessageId: record.clientMessageId,
          sequence: previous?.sequence ?? String(Date.parse(record.createdAt)),
          createdAt: record.createdAt,
          deliveryState: record.state === "failed" ? "failed" : "pending",
        };
        return {
          messagesByConversation: {
            ...state.messagesByConversation,
            [record.targetId]: previous
              ? existing.map((item) =>
                  item.clientMessageId === record.clientMessageId ? optimistic : item,
                )
              : [...existing, optimistic],
          },
        };
      });
    }
  },

  async syncMissedMessages(after) {
    const conversationId = get().activeConversationId;
    if (!conversationId) return;
    const existing = get().messagesByConversation[conversationId] ?? [];
    const cursor =
      after ?? [...existing].reverse().find((item) => !item.id.startsWith("temp-"))?.id;
    if (!cursor) return;
    try {
      const page = await api.listDmMessages(conversationId, {
        after: cursor,
        limit: DM_LIMITS.MESSAGE_PAGE_SIZE,
      });
      if (page.messages.length === 0) return;
      set((state) => {
        const current = state.messagesByConversation[conversationId] ?? [];
        return {
          messagesByConversation: {
            ...state.messagesByConversation,
            [conversationId]: mergeDmMessages(current, page.messages),
          },
        };
      });
    } catch {
      /* ignore sync failures */
    }
  },

  async reconcileMessage(conversationId, messageId) {
    if (
      (get().messagesByConversation[conversationId] ?? []).some((item) => item.id === messageId)
    ) {
      return;
    }
    try {
      const page = await api.listDmMessages(conversationId, {
        around: messageId,
        limit: DM_LIMITS.MESSAGE_PAGE_SIZE,
      });
      const target = page.messages.find((message) => message.id === messageId);
      set((state) => {
        const existingConversation = state.conversations.find((item) => item.id === conversationId);
        const isOwn = target?.senderId === accountUserId();
        const isActive = state.activeConversationId === conversationId;
        const wasPresent = (state.messagesByConversation[conversationId] ?? []).some(
          (message) => message.id === messageId,
        );
        return {
          messagesByConversation: {
            ...state.messagesByConversation,
            [conversationId]: mergeDmMessages(
              state.messagesByConversation[conversationId] ?? [],
              page.messages,
            ),
          },
          conversations:
            target && existingConversation
              ? upsertConversationList(state.conversations, {
                  ...existingConversation,
                  lastMessage: {
                    id: target.id,
                    content: target.content,
                    senderId: target.senderId,
                    createdAt: target.createdAt,
                    isDraft: false,
                  },
                  lastMessageAt: target.createdAt,
                  updatedAt: target.createdAt,
                  unreadCount: shouldIncrementDmUnread({
                    isOwn,
                    isActive,
                    wasPresent,
                  })
                    ? existingConversation.unreadCount + 1
                    : existingConversation.unreadCount,
                })
              : state.conversations,
        };
      });
    } catch {
      /* the normal reconnect/open reconciliation path will try again */
    }
  },

  async restoreSubscriptions() {
    const { activeConversationId } = get();
    if (activeConversationId) {
      socketManager.joinDm(activeConversationId);
      await get().syncMissedMessages();
    }
    get().flushSendQueue();
    await get().loadConversations();
  },

  setDraft(
    conversationId,
    content,
    replyToMessageId = null,
    attachmentPlaceholders = [],
    quotedMessageIds = [],
  ) {
    set((state) => ({
      draftsByConversation: {
        ...state.draftsByConversation,
        [conversationId]: {
          content: content.slice(0, DM_LIMITS.DRAFT_MAX_LENGTH),
          replyToMessageId,
          quotedMessageIds,
          attachmentPlaceholders,
        },
      },
      conversations: state.conversations.map((item) =>
        item.id === conversationId
          ? { ...item, draftPreview: content.trim() ? content.trim().slice(0, 80) : null }
          : item,
      ),
    }));

    const existingTimer = draftTimers.get(conversationId);
    if (existingTimer) clearTimeout(existingTimer);
    draftTimers.set(
      conversationId,
      setTimeout(() => {
        draftTimers.delete(conversationId);
        const draft = get().draftsByConversation[conversationId];
        if (!draft) return;
        const uid = offlineAccountScope();
        const hasDraft =
          Boolean(draft.content || draft.replyToMessageId) ||
          (draft.quotedMessageIds?.length ?? 0) > 0 ||
          (draft.attachmentPlaceholders?.length ?? 0) > 0;
        const pending = outbox.hasPending("dm", conversationId);
        if (uid && hasDraft) {
          void window.orrbit.offline.putDraft({
            key: `dm:${conversationId}`,
            accountId: uid,
            kind: "dm",
            targetId: conversationId,
            content: draft.content,
            replyToMessageId: draft.replyToMessageId,
            quotedMessageIds: draft.quotedMessageIds,
            attachmentPlaceholders: draft.attachmentPlaceholders,
            updatedAt: new Date().toISOString(),
          });
        } else if (uid && !pending) {
          void window.orrbit.offline.deleteDraft(uid, `dm:${conversationId}`);
        }
        if (!draft.content && pending) return;
        void api
          .saveDmDraft(conversationId, {
            content: draft.content,
            replyToMessageId: draft.replyToMessageId,
          })
          .catch(() => undefined);
      }, DRAFT_DEBOUNCE_MS),
    );
  },

  setReplyTarget(conversationId, message) {
    const draft = get().draftsByConversation[conversationId] ?? {
      content: "",
      replyToMessageId: null,
    };
    set((state) => ({
      replyTargetByConversation: {
        ...state.replyTargetByConversation,
        [conversationId]: message,
      },
    }));
    get().setDraft(
      conversationId,
      draft.content,
      message?.id ?? null,
      draft.attachmentPlaceholders,
      draft.quotedMessageIds,
    );
  },

  typingStart(conversationId) {
    socketManager.dmTypingStart(conversationId);
  },

  typingStop(conversationId) {
    socketManager.dmTypingStop(conversationId);
  },

  async markRead(conversationId, lastReadMessageId) {
    if (lastReadMessageId.startsWith("temp-")) return;
    try {
      await api.markDmRead(conversationId, lastReadMessageId);
      set((state) => ({
        conversations: state.conversations.map((item) =>
          item.id === conversationId ? { ...item, unreadCount: 0, importantUnreadCount: 0 } : item,
        ),
      }));
    } catch {
      /* ignore */
    }
  },

  async loadOlderMessages(conversationId) {
    const current = get().messagesByConversation[conversationId] ?? [];
    const oldest = current.find((item) => !item.id.startsWith("temp-"));
    if (!oldest || get().loadingOlder) return;

    set({ loadingOlder: true });
    try {
      const page = await api.listDmMessages(conversationId, {
        before: oldest.id,
        limit: DM_LIMITS.MESSAGE_PAGE_SIZE,
      });
      set((state) => ({
        loadingOlder: false,
        messagesByConversation: {
          ...state.messagesByConversation,
          [conversationId]: mergeDmMessages(
            state.messagesByConversation[conversationId] ?? [],
            page.messages.map(normalizeDmMessage),
          ),
        },
        hasMoreByConversation: {
          ...state.hasMoreByConversation,
          [conversationId]: page.hasMore,
        },
      }));
    } catch (err) {
      set({ loadingOlder: false, error: toMessage(err) });
    }
  },

  async toggleReaction(conversationId, messageId, emoji) {
    try {
      if (socketManager.connectionState === "connected") {
        socketManager.toggleDmReaction(messageId, emoji, (response) => {
          if (response?.ok && response.reactions) {
            set((state) => ({
              messagesByConversation: {
                ...state.messagesByConversation,
                [conversationId]: (state.messagesByConversation[conversationId] ?? []).map(
                  (item) =>
                    item.id === messageId
                      ? { ...item, reactions: response.reactions as DmReactionDTO[] }
                      : item,
                ),
              },
            }));
          }
        });
        return;
      }
      const result = await api.toggleDmReaction(messageId, emoji);
      set((state) => ({
        messagesByConversation: {
          ...state.messagesByConversation,
          [conversationId]: (state.messagesByConversation[conversationId] ?? []).map((item) =>
            item.id === messageId ? { ...item, reactions: result.reactions } : item,
          ),
        },
      }));
    } catch (err) {
      set({ error: toMessage(err) });
    }
  },

  async editMessage(messageId, content) {
    const conversationId = get().activeConversationId;
    const existing = conversationId
      ? (get().messagesByConversation[conversationId] ?? []).find((item) => item.id === messageId)
      : undefined;
    const expectedVersion = existing?.version ?? 1;
    try {
      const updated = await api.updateDmMessage(messageId, content, expectedVersion);
      if (conversationId) {
        set((state) => ({
          messagesByConversation: {
            ...state.messagesByConversation,
            [conversationId]: (state.messagesByConversation[conversationId] ?? []).map((item) =>
              item.id === messageId ? updated : item,
            ),
          },
          editingMessageId: null,
          error: null,
        }));
      }
      return "ok";
    } catch (err) {
      if (err instanceof ApiError && err.code === "MESSAGE_EDIT_CONFLICT") {
        set({ error: null });
        return "conflict";
      }
      set({ error: toMessage(err) });
      return "error";
    }
  },

  async deleteMessage(messageId, forEveryone = true) {
    try {
      if (forEveryone) await api.deleteDmMessageForEveryone(messageId);
      else await api.hideDmMessageForMe(messageId);
    } catch (err) {
      set({ error: toMessage(err) });
    }
  },

  startEditingMessage(messageId) {
    set({ editingMessageId: messageId });
  },

  setQuoteTargets(conversationId, messageIds) {
    const next = messageIds.slice(0, DM_LIMITS.MULTI_SELECT_LIMIT);
    set((state) => ({
      quoteIdsByConversation: {
        ...state.quoteIdsByConversation,
        [conversationId]: next,
      },
    }));
    const draft = get().draftsByConversation[conversationId];
    get().setDraft(
      conversationId,
      draft?.content ?? "",
      draft?.replyToMessageId ?? null,
      draft?.attachmentPlaceholders,
      next,
    );
  },

  clearQuoteTargets(conversationId) {
    set((state) => ({
      quoteIdsByConversation: { ...state.quoteIdsByConversation, [conversationId]: [] },
    }));
    const draft = get().draftsByConversation[conversationId];
    get().setDraft(
      conversationId,
      draft?.content ?? "",
      draft?.replyToMessageId ?? null,
      draft?.attachmentPlaceholders,
      [],
    );
  },

  enterSelectionMode(messageIds = []) {
    set({
      selectionMode: true,
      selectedMessageIds: messageIds.slice(0, DM_LIMITS.MULTI_SELECT_LIMIT),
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
        : [...state.selectedMessageIds, messageId].slice(0, DM_LIMITS.MULTI_SELECT_LIMIT);
      return { selectedMessageIds: next, selectionMode: next.length > 0 };
    });
  },

  openForwardPicker(messageIds) {
    set({ forwardMessageIds: messageIds });
  },

  closeForwardPicker() {
    set({ forwardMessageIds: null });
  },

  async forwardSelectedMessages(destinationConversationIds) {
    const messageIds = get().forwardMessageIds ?? get().selectedMessageIds;
    if (messageIds.length === 0) return;
    try {
      await api.forwardDmMessages({
        messageIds,
        destinationConversationIds,
        withAttribution: true,
      });
    } catch (err) {
      set({ error: toMessage(err) });
    }
  },

  async pinMessage(messageId) {
    try {
      await api.pinDmMessage(messageId);
      set((state) => {
        const next = { ...state.messagesByConversation };
        for (const [cid, messages] of Object.entries(next)) {
          next[cid] = messages.map((item) =>
            item.id === messageId ? { ...item, pinnedByMe: true } : item,
          );
        }
        return { messagesByConversation: next };
      });
    } catch (err) {
      set({ error: toMessage(err) });
    }
  },

  async unpinMessage(messageId) {
    try {
      await api.unpinDmMessage(messageId);
      set((state) => {
        const next = { ...state.messagesByConversation };
        for (const [cid, messages] of Object.entries(next)) {
          next[cid] = messages.map((item) =>
            item.id === messageId ? { ...item, pinnedByMe: false } : item,
          );
        }
        return { messagesByConversation: next };
      });
    } catch (err) {
      set({ error: toMessage(err) });
    }
  },

  async saveMessage(messageId) {
    try {
      await api.saveDmMessage(messageId);
      set((state) => {
        const next = { ...state.messagesByConversation };
        for (const [cid, messages] of Object.entries(next)) {
          next[cid] = messages.map((item) =>
            item.id === messageId ? { ...item, savedByMe: true } : item,
          );
        }
        return { messagesByConversation: next };
      });
    } catch (err) {
      set({ error: toMessage(err) });
    }
  },

  async unsaveMessage(messageId) {
    try {
      await api.unsaveDmMessage(messageId);
      set((state) => {
        const next = { ...state.messagesByConversation };
        for (const [cid, messages] of Object.entries(next)) {
          next[cid] = messages.map((item) =>
            item.id === messageId ? { ...item, savedByMe: false } : item,
          );
        }
        return { messagesByConversation: next };
      });
    } catch (err) {
      set({ error: toMessage(err) });
    }
  },

  setPinnedPanelOpen(open) {
    set({
      pinnedPanelOpen: open,
      favoritesPanelOpen: open ? false : get().favoritesPanelOpen,
      contentPanelOpen: open ? false : get().contentPanelOpen,
    });
  },

  setFavoritesPanelOpen(open) {
    set({
      favoritesPanelOpen: open,
      pinnedPanelOpen: open ? false : get().pinnedPanelOpen,
      contentPanelOpen: open ? false : get().contentPanelOpen,
    });
  },

  setContentPanelOpen(open) {
    set({
      contentPanelOpen: open,
      pinnedPanelOpen: open ? false : get().pinnedPanelOpen,
      favoritesPanelOpen: open ? false : get().favoritesPanelOpen,
    });
  },

  async openThread(messageId) {
    set({ loadingThread: true, error: null });
    try {
      const { rootId } = await api.openDmThread(messageId);
      const [page, rootFromList] = await Promise.all([
        api.listDmThreadReplies(rootId, { limit: DM_LIMITS.MESSAGE_PAGE_SIZE }),
        Promise.resolve(
          (get().messagesByConversation[get().activeConversationId ?? ""] ?? []).find(
            (item) => item.id === rootId,
          ) ?? null,
        ),
      ]);
      set({
        activeThreadRootId: rootId,
        activeThreadRoot: rootFromList,
        threadRepliesByRoot: {
          ...get().threadRepliesByRoot,
          [rootId]: page.messages.map(normalizeDmMessage),
        },
        loadingThread: false,
      });
    } catch (err) {
      set({ loadingThread: false, error: toMessage(err) });
    }
  },

  closeThread() {
    set({ activeThreadRootId: null, activeThreadRoot: null, loadingThread: false });
  },

  async jumpToMessage(conversationId, messageId) {
    if (get().activeConversationId !== conversationId) {
      await get().openConversation(conversationId);
    }
    const existing = (get().messagesByConversation[conversationId] ?? []).some(
      (item) => item.id === messageId,
    );
    if (!existing) {
      try {
        const page = await api.listDmMessages(conversationId, {
          around: messageId,
          limit: DM_LIMITS.MESSAGE_PAGE_SIZE,
        });
        set((state) => ({
          messagesByConversation: {
            ...state.messagesByConversation,
            [conversationId]: page.messages.map(normalizeDmMessage),
          },
        }));
      } catch (err) {
        set({ error: toMessage(err) });
        return;
      }
    }
    requestAnimationFrame(() => {
      document
        .querySelector(`[data-message-id="${messageId}"]`)
        ?.scrollIntoView({ block: "center", behavior: "smooth" });
    });
  },

  flushSendQueue() {
    void outbox.flush();
  },

  updatePeerPresence(userId: string, presenceStatus: DisplayPresenceStatus) {
    set((state) => ({
      conversations: state.conversations.map((conversation) =>
        conversation.peer?.id === userId
          ? {
              ...conversation,
              peer: {
                ...conversation.peer,
                presenceStatus,
              },
            }
          : conversation,
      ),
      activeDetail: state.activeDetail
        ? {
            ...state.activeDetail,
            peer:
              state.activeDetail.peer?.id === userId
                ? {
                    ...state.activeDetail.peer,
                    presenceStatus,
                  }
                : state.activeDetail.peer,
            members: state.activeDetail.members.map((member) =>
              member.userId === userId
                ? {
                    ...member,
                    user: {
                      ...member.user,
                      presenceStatus,
                    },
                  }
                : member,
            ),
          }
        : null,
    }));
  },

  reset() {
    const active = get().activeConversationId;
    if (active) socketManager.leaveDm(active);
    for (const timer of draftTimers.values()) clearTimeout(timer);
    draftTimers.clear();
    set({ ...initialState });
  },
}));
