import {
  type AssignConversationInput,
  type ConversationAssignmentUpdateDTO,
  type ConversationDTO,
  type ConversationLabelsUpdateDTO,
  type ConversationMessageDTO,
  type ConversationPriority,
  type ConversationPriorityUpdateDTO,
  type ConversationStatus,
  type ConversationStatusUpdateDTO,
  type ConversationSummaryDTO,
  type ConversationTypingUpdateDTO,
  type CreateConversationInput,
  type CreateConversationMessageInput,
  type LabelDTO,
  LIMITS,
  type ListConversationsQuery,
  SOCKET_EVENTS,
  type TeamDTO,
  type UpdateConversationInput,
} from "@orrbit/shared";
import { create } from "zustand";
import { api } from "../lib/api.js";
import { socketManager } from "../lib/socket.js";
import { getUserFacingErrorMessage } from "../lib/user-facing-error.js";

export type ConversationFilters = Omit<
  ListConversationsQuery,
  "workspaceId" | "before" | "limit" | "search"
>;

export interface ConversationTypingUser {
  userId: string;
  displayName: string;
}

interface ConversationState {
  workspaceId: string | null;
  conversations: ConversationSummaryDTO[];
  filters: ConversationFilters;
  search: string;
  hasMore: boolean;
  nextCursor: string | null;

  selectedConversationId: string | null;
  selectedConversation: ConversationDTO | null;
  messages: ConversationMessageDTO[];
  messagesHasMore: boolean;
  messagesNextCursor: string | null;
  typingUsers: ConversationTypingUser[];

  workspaceLabels: LabelDTO[];
  workspaceTeams: TeamDTO[];

  loadingList: boolean;
  loadingMore: boolean;
  loadingDetails: boolean;
  loadingOlderMessages: boolean;
  loadingMetadata: boolean;
  sendingMessage: boolean;
  mutatingWorkflow: boolean;
  error: string | null;

  attachRealtime: () => () => void;
  restoreSubscriptions: () => Promise<void>;
  setWorkspace: (workspaceId: string | null) => Promise<void>;
  setFilters: (filters: Partial<ConversationFilters>) => Promise<void>;
  setSearch: (search: string) => Promise<void>;
  refreshList: () => Promise<void>;
  loadMore: () => Promise<void>;
  createConversation: (input: CreateConversationInput) => Promise<ConversationDTO | null>;
  updateConversation: (
    conversationId: string,
    input: UpdateConversationInput,
  ) => Promise<ConversationDTO | null>;
  selectConversation: (conversationId: string | null) => Promise<void>;
  loadOlderMessages: () => Promise<void>;
  sendReply: (
    content: string,
    mentionedUserIds?: string[],
  ) => Promise<ConversationMessageDTO | null>;
  sendPrivateNote: (
    content: string,
    mentionedUserIds?: string[],
  ) => Promise<ConversationMessageDTO | null>;
  assign: (input: AssignConversationInput) => Promise<ConversationDTO | null>;
  setStatus: (status: ConversationStatus) => Promise<ConversationDTO | null>;
  setPriority: (priority: ConversationPriority) => Promise<ConversationDTO | null>;
  addLabel: (labelId: string) => Promise<ConversationDTO | null>;
  removeLabel: (labelId: string) => Promise<ConversationDTO | null>;
  typingStart: () => void;
  typingStop: () => void;
  clearError: () => void;
  reset: () => void;
}

const defaultFilters: ConversationFilters = {
  filter: "all",
  sort: "last_activity",
};

const initialState = {
  workspaceId: null as string | null,
  conversations: [] as ConversationSummaryDTO[],
  filters: defaultFilters,
  search: "",
  hasMore: false,
  nextCursor: null as string | null,
  selectedConversationId: null as string | null,
  selectedConversation: null as ConversationDTO | null,
  messages: [] as ConversationMessageDTO[],
  messagesHasMore: false,
  messagesNextCursor: null as string | null,
  typingUsers: [] as ConversationTypingUser[],
  workspaceLabels: [] as LabelDTO[],
  workspaceTeams: [] as TeamDTO[],
  loadingList: false,
  loadingMore: false,
  loadingDetails: false,
  loadingOlderMessages: false,
  loadingMetadata: false,
  sendingMessage: false,
  mutatingWorkflow: false,
  error: null as string | null,
};

let listRequestVersion = 0;

export const useConversationStore = create<ConversationState>((set, get) => {
  const reconcileConversation = (conversation: ConversationDTO): void => {
    set((state) => ({
      conversations: upsertConversation(state.conversations, conversation),
      selectedConversation:
        state.selectedConversationId === conversation.id
          ? conversation
          : state.selectedConversation,
    }));
  };

  const createMessage = async (
    type: CreateConversationMessageInput["type"],
    content: string,
    mentionedUserIds?: string[],
  ): Promise<ConversationMessageDTO | null> => {
    const conversationId = get().selectedConversationId;
    if (!conversationId || !content.trim()) return null;
    set({ sendingMessage: true, error: null });
    try {
      const message = await api.createConversationMessage(conversationId, {
        content,
        type,
        mentionedUserIds,
      });
      set((state) => ({
        sendingMessage: false,
        messages:
          state.selectedConversationId === conversationId
            ? mergeMessages(state.messages, [message])
            : state.messages,
        conversations: updateConversationSummary(state.conversations, conversationId, {
          lastMessage: message,
          lastActivityAt: message.createdAt,
        }),
      }));
      return message;
    } catch (error) {
      set({ sendingMessage: false, error: toMessage(error) });
      return null;
    }
  };

  const workflowMutation = async (
    mutate: (conversationId: string) => Promise<ConversationDTO>,
  ): Promise<ConversationDTO | null> => {
    const conversationId = get().selectedConversationId;
    if (!conversationId) return null;
    set({ mutatingWorkflow: true, error: null });
    try {
      const conversation = await mutate(conversationId);
      reconcileConversation(conversation);
      set({ mutatingWorkflow: false });
      return conversation;
    } catch (error) {
      set({ mutatingWorkflow: false, error: toMessage(error) });
      return null;
    }
  };

  return {
    ...initialState,

    attachRealtime() {
      return socketManager.bindSocket("conversations", (socket, generation) => {
        const isActive = () => generation === socketManager.currentGeneration;

        const reconcileWorkflowUpdate = (
          conversationId: string,
          updatedAt: string,
          patch: Partial<ConversationSummaryDTO>,
        ) => {
          if (!isActive()) return;
          set((state) => ({
            conversations: updateConversationSummary(
              state.conversations,
              conversationId,
              patch,
              updatedAt,
            ),
            selectedConversation:
              state.selectedConversation?.id === conversationId &&
              state.selectedConversation.updatedAt <= updatedAt
                ? { ...state.selectedConversation, ...patch, updatedAt }
                : state.selectedConversation,
          }));
        };

        const onMessage = (message: ConversationMessageDTO) => {
          if (!isActive()) return;
          set((state) => {
            if (state.selectedConversationId !== message.conversationId) {
              return {
                conversations: updateConversationSummary(
                  state.conversations,
                  message.conversationId,
                  { lastMessage: message, lastActivityAt: message.createdAt },
                ),
              };
            }
            return {
              messages: mergeMessages(state.messages, [message]),
              conversations: updateConversationSummary(
                state.conversations,
                message.conversationId,
                { lastMessage: message, lastActivityAt: message.createdAt },
              ),
            };
          });
        };

        const onMessageUpdated = (message: ConversationMessageDTO) => {
          if (!isActive()) return;
          set((state) => ({
            messages:
              state.selectedConversationId === message.conversationId
                ? mergeMessages(state.messages, [message])
                : state.messages,
            conversations: state.conversations.map((conversation) =>
              conversation.id === message.conversationId &&
              conversation.lastMessage?.id === message.id
                ? { ...conversation, lastMessage: message }
                : conversation,
            ),
          }));
        };

        const onTyping = (update: ConversationTypingUpdateDTO) => {
          if (!isActive()) return;
          if (get().selectedConversationId !== update.conversationId) return;
          set((state) => {
            const others = state.typingUsers.filter((user) => user.userId !== update.userId);
            return {
              typingUsers: update.isTyping
                ? [...others, { userId: update.userId, displayName: update.displayName }]
                : others,
            };
          });
        };

        const onStatus = (update: ConversationStatusUpdateDTO) => {
          reconcileWorkflowUpdate(update.conversationId, update.updatedAt, {
            status: update.status,
          });
        };
        const onPriority = (update: ConversationPriorityUpdateDTO) => {
          reconcileWorkflowUpdate(update.conversationId, update.updatedAt, {
            priority: update.priority,
          });
        };
        const onAssignment = (update: ConversationAssignmentUpdateDTO) => {
          reconcileWorkflowUpdate(update.conversationId, update.updatedAt, {
            assignment: update.assignment,
          });
        };
        const onLabels = (update: ConversationLabelsUpdateDTO) => {
          reconcileWorkflowUpdate(update.conversationId, update.updatedAt, {
            labels: update.labels,
          });
        };

        socket.on(SOCKET_EVENTS.CONVERSATION_MESSAGE_NEW, onMessage);
        socket.on(SOCKET_EVENTS.CONVERSATION_MESSAGE_UPDATED, onMessageUpdated);
        socket.on(SOCKET_EVENTS.CONVERSATION_TYPING_UPDATE, onTyping);
        socket.on(SOCKET_EVENTS.CONVERSATION_STATUS_UPDATED, onStatus);
        socket.on(SOCKET_EVENTS.CONVERSATION_PRIORITY_UPDATED, onPriority);
        socket.on(SOCKET_EVENTS.CONVERSATION_ASSIGNMENT_UPDATED, onAssignment);
        socket.on(SOCKET_EVENTS.CONVERSATION_LABELS_UPDATED, onLabels);

        return () => {
          socket.off(SOCKET_EVENTS.CONVERSATION_MESSAGE_NEW, onMessage);
          socket.off(SOCKET_EVENTS.CONVERSATION_MESSAGE_UPDATED, onMessageUpdated);
          socket.off(SOCKET_EVENTS.CONVERSATION_TYPING_UPDATE, onTyping);
          socket.off(SOCKET_EVENTS.CONVERSATION_STATUS_UPDATED, onStatus);
          socket.off(SOCKET_EVENTS.CONVERSATION_PRIORITY_UPDATED, onPriority);
          socket.off(SOCKET_EVENTS.CONVERSATION_ASSIGNMENT_UPDATED, onAssignment);
          socket.off(SOCKET_EVENTS.CONVERSATION_LABELS_UPDATED, onLabels);
        };
      });
    },

    async restoreSubscriptions() {
      const conversationId = get().selectedConversationId;
      if (conversationId) {
        socketManager.joinConversation(conversationId);
      }
    },

    async setWorkspace(workspaceId) {
      const requestVersion = ++listRequestVersion;
      const previousConversationId = get().selectedConversationId;
      if (previousConversationId) socketManager.leaveConversation(previousConversationId);
      set({
        ...initialState,
        workspaceId,
        filters: get().filters,
        loadingList: Boolean(workspaceId),
        loadingMetadata: Boolean(workspaceId),
      });
      if (!workspaceId) return;

      const query = buildListQuery(workspaceId, get());
      const [list, labels, teams] = await Promise.allSettled([
        api.listConversations(query),
        api.listWorkspaceLabels(workspaceId),
        api.listWorkspaceTeams(workspaceId),
      ]);
      if (get().workspaceId !== workspaceId || listRequestVersion !== requestVersion) return;
      set({
        conversations: list.status === "fulfilled" ? list.value.conversations : [],
        hasMore: list.status === "fulfilled" ? list.value.hasMore : false,
        nextCursor: list.status === "fulfilled" ? list.value.nextCursor : null,
        workspaceLabels: labels.status === "fulfilled" ? labels.value : [],
        workspaceTeams: teams.status === "fulfilled" ? teams.value : [],
        loadingList: false,
        loadingMetadata: false,
        error: firstRejectionMessage([list, labels, teams]),
      });
    },

    async setFilters(filters) {
      set((state) => {
        const next = { ...state.filters, ...filters };
        for (const key of Object.keys(filters) as Array<keyof ConversationFilters>) {
          if (filters[key] === undefined) {
            delete next[key];
          }
        }
        return { filters: next };
      });
      await get().refreshList();
    },

    async setSearch(search) {
      set({ search });
      await get().refreshList();
    },

    async refreshList() {
      const workspaceId = get().workspaceId;
      if (!workspaceId) return;
      const requestVersion = ++listRequestVersion;
      set({ loadingList: true, loadingMore: false, error: null });
      const requestedQuery = buildListQuery(workspaceId, get());
      try {
        const page = await api.listConversations(requestedQuery);
        if (get().workspaceId !== workspaceId || listRequestVersion !== requestVersion) return;
        set({
          conversations: page.conversations,
          hasMore: page.hasMore,
          nextCursor: page.nextCursor,
          loadingList: false,
        });
      } catch (error) {
        if (get().workspaceId !== workspaceId || listRequestVersion !== requestVersion) return;
        set({ loadingList: false, error: toMessage(error) });
      }
    },

    async loadMore() {
      const state = get();
      if (!state.workspaceId || !state.hasMore || !state.nextCursor || state.loadingMore) return;
      const workspaceId = state.workspaceId;
      const cursor = state.nextCursor;
      const requestVersion = listRequestVersion;
      set({ loadingMore: true, error: null });
      try {
        const page = await api.listConversations({
          ...buildListQuery(workspaceId, get()),
          before: cursor,
        });
        if (get().workspaceId !== workspaceId || listRequestVersion !== requestVersion) return;
        set((current) => ({
          conversations: mergeConversations(current.conversations, page.conversations),
          hasMore: page.hasMore,
          nextCursor: page.nextCursor,
          loadingMore: false,
        }));
      } catch (error) {
        if (get().workspaceId !== workspaceId || listRequestVersion !== requestVersion) return;
        set({ loadingMore: false, error: toMessage(error) });
      }
    },

    async createConversation(input) {
      set({ error: null });
      try {
        const conversation = await api.createConversation(input);
        if (get().workspaceId === conversation.workspaceId) {
          reconcileConversation(conversation);
          await get().selectConversation(conversation.id);
        }
        return conversation;
      } catch (error) {
        set({ error: toMessage(error) });
        return null;
      }
    },

    async updateConversation(conversationId, input) {
      try {
        const conversation = await api.updateConversation(conversationId, input);
        reconcileConversation(conversation);
        return conversation;
      } catch (error) {
        set({ error: toMessage(error) });
        return null;
      }
    },

    async selectConversation(conversationId) {
      const previous = get().selectedConversationId;
      if (previous === conversationId && get().selectedConversation) return;
      if (previous) socketManager.leaveConversation(previous);
      const keepDetails = previous === conversationId ? get().selectedConversation : null;
      const keepMessages = previous === conversationId ? get().messages : [];
      set({
        selectedConversationId: conversationId,
        selectedConversation: keepDetails,
        messages: keepMessages,
        messagesHasMore: keepMessages.length > 0 ? get().messagesHasMore : false,
        messagesNextCursor: keepMessages.length > 0 ? get().messagesNextCursor : null,
        typingUsers: [],
        loadingDetails: Boolean(conversationId),
        error: null,
      });
      if (!conversationId) return;
      socketManager.joinConversation(conversationId);
      try {
        const result = await api.getConversation(conversationId, {
          limit: LIMITS.MESSAGE_PAGE_SIZE,
        });
        if (get().selectedConversationId !== conversationId) return;
        set({
          selectedConversation: result.conversation,
          messages: result.messagePage.messages,
          messagesHasMore: result.messagePage.hasMore,
          messagesNextCursor: result.messagePage.nextCursor,
          loadingDetails: false,
        });
        reconcileConversation(result.conversation);
      } catch (error) {
        if (get().selectedConversationId === conversationId) {
          socketManager.leaveConversation(conversationId);
          set({
            loadingDetails: false,
            error: keepDetails || keepMessages.length ? null : toMessage(error),
          });
        }
      }
    },

    async loadOlderMessages() {
      const state = get();
      if (
        !state.selectedConversationId ||
        !state.messagesHasMore ||
        !state.messagesNextCursor ||
        state.loadingOlderMessages
      ) {
        return;
      }
      const conversationId = state.selectedConversationId;
      set({ loadingOlderMessages: true, error: null });
      try {
        const page = await api.listConversationMessages(conversationId, {
          before: state.messagesNextCursor,
          limit: LIMITS.MESSAGE_PAGE_SIZE,
        });
        if (get().selectedConversationId !== conversationId) return;
        set((current) => ({
          messages: mergeMessages(page.messages, current.messages),
          messagesHasMore: page.hasMore,
          messagesNextCursor: page.nextCursor,
          loadingOlderMessages: false,
        }));
      } catch (error) {
        if (get().selectedConversationId !== conversationId) return;
        set({ loadingOlderMessages: false, error: toMessage(error) });
      }
    },

    sendReply(content, mentionedUserIds) {
      return createMessage("reply", content, mentionedUserIds);
    },

    sendPrivateNote(content, mentionedUserIds) {
      return createMessage("private_note", content, mentionedUserIds);
    },

    assign(input) {
      return workflowMutation((id) => api.assignConversation(id, input));
    },

    setStatus(status) {
      return workflowMutation((id) => api.updateConversationStatus(id, { status }));
    },

    setPriority(priority) {
      return workflowMutation((id) => api.updateConversationPriority(id, { priority }));
    },

    addLabel(labelId) {
      return workflowMutation((id) => api.addConversationLabel(id, { labelId }));
    },

    removeLabel(labelId) {
      return workflowMutation((id) => api.removeConversationLabel(id, labelId));
    },

    typingStart() {
      const id = get().selectedConversationId;
      if (id) socketManager.conversationTypingStart(id);
    },

    typingStop() {
      const id = get().selectedConversationId;
      if (id) socketManager.conversationTypingStop(id);
    },

    clearError() {
      set({ error: null });
    },

    reset() {
      listRequestVersion += 1;
      const selectedId = get().selectedConversationId;
      if (selectedId) socketManager.leaveConversation(selectedId);
      set({ ...initialState });
    },
  };
});

function buildListQuery(
  workspaceId: string,
  state: Pick<ConversationState, "filters" | "search">,
): ListConversationsQuery {
  return {
    workspaceId,
    ...state.filters,
    ...(state.search.trim() ? { search: state.search.trim() } : {}),
    limit: LIMITS.CONVERSATION_PAGE_SIZE,
  };
}

function mergeMessages(
  first: ConversationMessageDTO[],
  second: ConversationMessageDTO[],
): ConversationMessageDTO[] {
  const byId = new Map(first.map((message) => [message.id, message]));
  for (const message of second) byId.set(message.id, message);
  return [...byId.values()].sort(
    (a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
  );
}

function mergeConversations(
  first: ConversationSummaryDTO[],
  second: ConversationSummaryDTO[],
): ConversationSummaryDTO[] {
  const byId = new Map(first.map((conversation) => [conversation.id, conversation]));
  for (const conversation of second) byId.set(conversation.id, conversation);
  return [...byId.values()];
}

function upsertConversation(
  conversations: ConversationSummaryDTO[],
  conversation: ConversationDTO,
): ConversationSummaryDTO[] {
  const index = conversations.findIndex((item) => item.id === conversation.id);
  if (index < 0) return [conversation, ...conversations];
  const next = [...conversations];
  next[index] = conversation;
  return next;
}

function updateConversationSummary(
  conversations: ConversationSummaryDTO[],
  conversationId: string,
  patch: Partial<ConversationSummaryDTO>,
  updatedAt?: string,
): ConversationSummaryDTO[] {
  return conversations.map((conversation) => {
    if (conversation.id !== conversationId) return conversation;
    if (updatedAt && conversation.updatedAt > updatedAt) return conversation;
    return { ...conversation, ...patch, ...(updatedAt ? { updatedAt } : {}) };
  });
}

function firstRejectionMessage(results: PromiseSettledResult<unknown>[]): string | null {
  const rejected = results.find(
    (result): result is PromiseRejectedResult => result.status === "rejected",
  );
  return rejected ? toMessage(rejected.reason) : null;
}

function toMessage(error: unknown): string {
  return getUserFacingErrorMessage(error, "conversation");
}
