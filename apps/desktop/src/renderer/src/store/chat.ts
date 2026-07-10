import { create } from "zustand";
import {
  LIMITS,
  SOCKET_EVENTS,
  type ChannelDTO,
  type CreateChannelInput,
  type MessageDTO,
  type PresenceStatus,
  type TypingUpdateDTO,
  type WorkspaceDTO,
} from "@orrbit/shared";
import { api } from "../lib/api.js";
import { socketManager } from "../lib/socket.js";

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
  presence: Record<string, PresenceStatus>;
  typingByChannel: Record<string, TypingUser[]>;

  loadingWorkspaces: boolean;
  loadingChannels: boolean;
  loadingMessages: boolean;
  loadingOlder: boolean;
  error: string | null;

  attachRealtime: () => () => void;
  loadWorkspaces: () => Promise<void>;
  selectWorkspace: (workspaceId: string) => Promise<void>;
  selectChannel: (channelId: string) => Promise<void>;
  loadOlderMessages: (channelId: string) => Promise<void>;
  sendMessage: (channelId: string, content: string) => void;
  editMessage: (messageId: string, content: string) => Promise<void>;
  deleteMessage: (messageId: string) => Promise<void>;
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
  presence: {} as Record<string, PresenceStatus>,
  typingByChannel: {} as Record<string, TypingUser[]>,
  loadingWorkspaces: false,
  loadingChannels: false,
  loadingMessages: false,
  loadingOlder: false,
  error: null as string | null,
};

export const useChatStore = create<ChatState>((set, get) => ({
  ...initialState,

  attachRealtime() {
    const socket = socketManager.instance;
    if (!socket) return () => undefined;

    const onNew = (message: MessageDTO) => {
      set((state) => {
        const existing = state.messagesByChannel[message.channelId] ?? [];
        if (existing.some((m) => m.id === message.id)) return state;
        return {
          messagesByChannel: {
            ...state.messagesByChannel,
            [message.channelId]: [...existing, message],
          },
        };
      });
    };

    const onUpdated = (message: MessageDTO) => {
      set((state) => {
        const existing = state.messagesByChannel[message.channelId];
        if (!existing) return state;
        return {
          messagesByChannel: {
            ...state.messagesByChannel,
            [message.channelId]: existing.map((m) => (m.id === message.id ? message : m)),
          },
        };
      });
    };

    const onDeleted = (payload: { channelId: string; messageId: string }) => {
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

    const onPresence = (payload: { userId: string; status: PresenceStatus }) => {
      set((state) => ({
        presence: { ...state.presence, [payload.userId]: payload.status },
      }));
    };

    socket.on(SOCKET_EVENTS.MESSAGE_NEW, onNew);
    socket.on(SOCKET_EVENTS.MESSAGE_UPDATED, onUpdated);
    socket.on(SOCKET_EVENTS.MESSAGE_DELETED, onDeleted);
    socket.on(SOCKET_EVENTS.TYPING_UPDATE, onTyping);
    socket.on(SOCKET_EVENTS.PRESENCE_UPDATED, onPresence);

    return () => {
      socket.off(SOCKET_EVENTS.MESSAGE_NEW, onNew);
      socket.off(SOCKET_EVENTS.MESSAGE_UPDATED, onUpdated);
      socket.off(SOCKET_EVENTS.MESSAGE_DELETED, onDeleted);
      socket.off(SOCKET_EVENTS.TYPING_UPDATE, onTyping);
      socket.off(SOCKET_EVENTS.PRESENCE_UPDATED, onPresence);
    };
  },

  async loadWorkspaces() {
    set({ loadingWorkspaces: true, error: null });
    try {
      const workspaces = await api.listWorkspaces();
      set({ workspaces, loadingWorkspaces: false });
      const current = get().activeWorkspaceId;
      const target = current ?? workspaces[0]?.id ?? null;
      if (target && target !== current) {
        await get().selectWorkspace(target);
      } else if (!target) {
        set({ channels: [], activeChannelId: null });
      }
    } catch (err) {
      set({ loadingWorkspaces: false, error: toMessage(err) });
    }
  },

  async selectWorkspace(workspaceId) {
    const previousChannelId = get().activeChannelId;
    if (previousChannelId) {
      socketManager.leaveChannel(previousChannelId);
    }
    set({
      activeWorkspaceId: workspaceId,
      loadingChannels: true,
      channels: [],
      activeChannelId: null,
      error: null,
    });
    socketManager.joinWorkspace(workspaceId);
    try {
      const channels = await api.listChannels(workspaceId);
      set({ channels, loadingChannels: false });
      const first = channels[0];
      if (first) await get().selectChannel(first.id);
    } catch (err) {
      set({ loadingChannels: false, error: toMessage(err) });
    }
  },

  async selectChannel(channelId) {
    const previous = get().activeChannelId;
    if (previous && previous !== channelId) {
      socketManager.leaveChannel(previous);
    }
    set({ activeChannelId: channelId });
    socketManager.joinChannel(channelId);

    // Load messages only if we have not already cached this channel.
    if (get().messagesByChannel[channelId]) return;

    set({ loadingMessages: true, error: null });
    try {
      const page = await api.listMessages(channelId, { limit: LIMITS.MESSAGE_PAGE_SIZE });
      set((state) => ({
        loadingMessages: false,
        messagesByChannel: { ...state.messagesByChannel, [channelId]: page.messages },
        hasMoreByChannel: { ...state.hasMoreByChannel, [channelId]: page.hasMore },
      }));
    } catch (err) {
      set({ loadingMessages: false, error: toMessage(err) });
    }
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
          [channelId]: [...page.messages, ...(state.messagesByChannel[channelId] ?? [])],
        },
        hasMoreByChannel: { ...state.hasMoreByChannel, [channelId]: page.hasMore },
      }));
    } catch (err) {
      set({ loadingOlder: false, error: toMessage(err) });
    }
  },

  sendMessage(channelId, content) {
    // Realtime path: the server persists and broadcasts message:new to everyone
    // in the channel room (including us), where onNew appends it.
    socketManager.sendMessage(channelId, content);
  },

  async editMessage(messageId, content) {
    try {
      await api.updateMessage(messageId, content);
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
  return err instanceof Error ? err.message : "Something went wrong";
}
