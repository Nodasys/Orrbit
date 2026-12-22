import {
  type AssignConversationInput,
  type ConversationMessageType,
  type ConversationStatus,
  type ManualPresenceStatus,
  SOCKET_EVENTS,
  type UpdateProgressDTO,
} from "@orrbit/shared";
import { io, type Socket } from "socket.io-client";
import { getActivityLevel } from "./activity-level.js";
import { config } from "./config.js";
import { DmRoomSubscriptions } from "./socket-subscriptions.js";

type SocketBinder = (socket: Socket, generation: number) => () => void;

export function canReuseSocket(
  currentAccessToken: string | null,
  state: SocketState,
  nextAccessToken: string,
): boolean {
  return (
    currentAccessToken === nextAccessToken && (state === "connecting" || state === "connected")
  );
}

/**
 * Wraps the Socket.IO client. Connection retries are owned by the centralized
 * connection manager — not Socket.IO's built-in reconnection loop.
 */
class SocketManager {
  private socket: Socket | null = null;
  private accessToken: string | null = null;
  private generation = 0;
  private state: SocketState = "disconnected";
  private stateListeners = new Set<(state: SocketState) => void>();
  private connectListeners = new Set<() => void>();
  private disconnectListeners = new Set<(reason: string) => void>();
  private errorListeners = new Set<(message: string) => void>();
  private binders = new Map<string, { binder: SocketBinder; cleanup: (() => void) | null }>();
  private dmRooms = new DmRoomSubscriptions();
  private presenceCleanup: (() => void) | null = null;

  private setState(state: SocketState): void {
    this.state = state;
    for (const listener of this.stateListeners) listener(state);
  }

  get currentGeneration(): number {
    return this.generation;
  }

  connect(accessToken: string): Socket {
    if (this.socket && canReuseSocket(this.accessToken, this.state, accessToken)) {
      return this.socket;
    }
    this.generation += 1;
    this.accessToken = accessToken;

    for (const entry of this.binders.values()) {
      entry.cleanup?.();
      entry.cleanup = null;
    }

    if (this.socket) {
      this.socket.removeAllListeners();
      this.socket.disconnect();
    }

    this.socket = io(config.socketUrl, {
      auth: {
        token: accessToken,
        clientVersion: config.clientVersion,
        platform: config.clientPlatform,
        channel: config.clientChannel,
        apiContractVersion: config.apiContractVersion,
        localDataSchemaVersion: config.localDataSchemaVersion,
        capabilities: config.clientCapabilities,
        // Lets the server start this connection as away instead of online.
        activityState: getActivityLevel(),
      },
      transports: ["websocket"],
      autoConnect: true,
      reconnection: false,
    });

    this.setState("connecting");

    this.socket.on("connect", () => {
      this.setState("connected");
      if (this.presenceCleanup) this.presenceCleanup();
      if (this.socket) {
        const socketRef = this.socket;
        void import("../store/presence.js").then(({ startClientPresenceService }) => {
          if (this.socket === socketRef) {
            this.presenceCleanup = startClientPresenceService(socketRef);
          }
        });
      }
      for (const conversationId of this.dmRooms.list()) {
        this.socket?.emit(SOCKET_EVENTS.DM_JOIN, { conversationId });
      }
      for (const listener of this.connectListeners) listener();
    });

    this.socket.on("disconnect", (reason) => {
      this.setState("disconnected");
      if (this.presenceCleanup) {
        this.presenceCleanup();
        this.presenceCleanup = null;
      }
      for (const listener of this.disconnectListeners) listener(reason);
    });

    this.socket.on("connect_error", (error) => {
      this.setState("error");
      for (const listener of this.errorListeners) listener(error.message);
    });

    this.mountBinders();
    return this.socket;
  }

  disconnect(clearSubscriptions = true): void {
    if (this.presenceCleanup) {
      this.presenceCleanup();
      this.presenceCleanup = null;
    }
    for (const entry of this.binders.values()) {
      entry.cleanup?.();
      entry.cleanup = null;
    }
    this.socket?.removeAllListeners();
    this.socket?.disconnect();
    this.socket = null;
    this.accessToken = null;
    if (clearSubscriptions) this.dmRooms.clear();
    this.setState("disconnected");
  }

  bindSocket(key: string, binder: SocketBinder): () => void {
    const existing = this.binders.get(key);
    existing?.cleanup?.();

    const entry = { binder, cleanup: null as (() => void) | null };
    this.binders.set(key, entry);

    if (this.socket) {
      entry.cleanup = binder(this.socket, this.generation);
    }

    return () => {
      entry.cleanup?.();
      this.binders.delete(key);
    };
  }

  /** Number of keyed realtime binders currently registered (dev diagnostics). */
  getRealtimeBinderCount(): number {
    return this.binders.size;
  }

  private mountBinders(): void {
    if (!this.socket) return;
    for (const entry of this.binders.values()) {
      entry.cleanup?.();
      entry.cleanup = entry.binder(this.socket, this.generation);
    }
  }

  get instance(): Socket | null {
    return this.socket;
  }

  get connectionState(): SocketState {
    return this.state;
  }

  onConnectionState(listener: (state: SocketState) => void): () => void {
    this.stateListeners.add(listener);
    listener(this.state);
    return () => this.stateListeners.delete(listener);
  }

  onTransportConnected(listener: () => void): () => void {
    this.connectListeners.add(listener);
    if (this.state === "connected") listener();
    return () => this.connectListeners.delete(listener);
  }

  onTransportDisconnected(listener: (reason: string) => void): () => void {
    this.disconnectListeners.add(listener);
    return () => this.disconnectListeners.delete(listener);
  }

  onTransportError(listener: (message: string) => void): () => void {
    this.errorListeners.add(listener);
    return () => this.errorListeners.delete(listener);
  }

  joinWorkspace(workspaceId: string): void {
    this.socket?.emit(SOCKET_EVENTS.WORKSPACE_JOIN, { workspaceId });
  }

  joinChannel(channelId: string): void {
    this.socket?.emit(SOCKET_EVENTS.CHANNEL_JOIN, { channelId });
  }

  leaveChannel(channelId: string): void {
    this.socket?.emit(SOCKET_EVENTS.CHANNEL_LEAVE, { channelId });
  }

  sendMessage(
    channelId: string,
    input: {
      content: string;
      mentionedUserIds?: string[];
      mentionedChannelIds?: string[];
      replyToMessageId?: string | null;
      quotedMessageIds?: string[];
      clientMessageId?: string;
      attachmentIds?: string[];
      attachmentSpoilers?: boolean[];
    },
    ack?: (response: { ok: boolean; message?: unknown; error?: string }) => void,
  ): void {
    if (!this.socket) {
      ack?.({ ok: false, error: "disconnected" });
      return;
    }
    const timeout = window.setTimeout(() => ack?.({ ok: false, error: "timeout" }), 15_000);
    this.socket.emit(
      SOCKET_EVENTS.MESSAGE_SEND,
      {
        channelId,
        content: input.content,
        mentionedUserIds: input.mentionedUserIds,
        mentionedChannelIds: input.mentionedChannelIds,
        replyToMessageId: input.replyToMessageId ?? null,
        quotedMessageIds: input.quotedMessageIds ?? [],
        clientMessageId: input.clientMessageId,
        attachmentIds: input.attachmentIds ?? [],
        attachmentSpoilers: input.attachmentSpoilers ?? [],
      },
      (response: { ok: boolean; message?: unknown; error?: string }) => {
        window.clearTimeout(timeout);
        ack?.(response);
      },
    );
  }

  typingStart(channelId: string): void {
    this.socket?.emit(SOCKET_EVENTS.MESSAGE_TYPING_START, { channelId });
  }

  typingStop(channelId: string): void {
    this.socket?.emit(SOCKET_EVENTS.MESSAGE_TYPING_STOP, { channelId });
  }

  joinConversation(conversationId: string): void {
    this.socket?.emit(SOCKET_EVENTS.CONVERSATION_JOIN, { conversationId });
  }

  leaveConversation(conversationId: string): void {
    this.socket?.emit(SOCKET_EVENTS.CONVERSATION_LEAVE, { conversationId });
  }

  sendConversationMessage(
    conversationId: string,
    content: string,
    type: ConversationMessageType = "reply",
    mentionedUserIds?: string[],
  ): void {
    this.socket?.emit(SOCKET_EVENTS.CONVERSATION_MESSAGE_SEND, {
      conversationId,
      content,
      type,
      mentionedUserIds,
    });
  }

  conversationTypingStart(conversationId: string): void {
    this.socket?.emit(SOCKET_EVENTS.CONVERSATION_TYPING_START, { conversationId });
  }

  conversationTypingStop(conversationId: string): void {
    this.socket?.emit(SOCKET_EVENTS.CONVERSATION_TYPING_STOP, { conversationId });
  }

  updateConversationStatus(conversationId: string, status: ConversationStatus): void {
    this.socket?.emit(SOCKET_EVENTS.CONVERSATION_STATUS_UPDATE, {
      conversationId,
      status,
    });
  }

  updateConversationAssignment(conversationId: string, assignment: AssignConversationInput): void {
    this.socket?.emit(SOCKET_EVENTS.CONVERSATION_ASSIGNMENT_UPDATE, {
      conversationId,
      ...assignment,
    });
  }

  updatePresence(status: ManualPresenceStatus): void {
    this.socket?.emit(SOCKET_EVENTS.PRESENCE_MANUAL_UPDATE, { status });
  }

  updateActivityState(activityState: "active" | "idle"): void {
    this.socket?.emit(SOCKET_EVENTS.PRESENCE_ACTIVITY_UPDATE, { activityState });
  }

  joinThread(threadRootMessageId: string): void {
    this.socket?.emit(SOCKET_EVENTS.THREAD_JOIN, { threadRootMessageId });
  }

  leaveThread(threadRootMessageId: string): void {
    this.socket?.emit(SOCKET_EVENTS.THREAD_LEAVE, { threadRootMessageId });
  }

  sendThreadReply(
    channelId: string,
    threadRootMessageId: string,
    input: {
      content: string;
      mentionedUserIds?: string[];
      mentionedChannelIds?: string[];
      clientMessageId?: string;
    },
    ack?: (response: { ok: boolean; message?: unknown; error?: string }) => void,
  ): void {
    if (!this.socket) {
      ack?.({ ok: false, error: "disconnected" });
      return;
    }
    const timeout = window.setTimeout(() => ack?.({ ok: false, error: "timeout" }), 15_000);
    this.socket.emit(
      SOCKET_EVENTS.THREAD_REPLY_SEND,
      { channelId, threadRootMessageId, ...input },
      (response: { ok: boolean; message?: unknown; error?: string }) => {
        window.clearTimeout(timeout);
        ack?.(response);
      },
    );
  }

  threadTypingStart(channelId: string, threadRootMessageId: string): void {
    this.socket?.emit(SOCKET_EVENTS.THREAD_TYPING_START, { channelId, threadRootMessageId });
  }

  threadTypingStop(channelId: string, threadRootMessageId: string): void {
    this.socket?.emit(SOCKET_EVENTS.THREAD_TYPING_STOP, { channelId, threadRootMessageId });
  }

  toggleReaction(
    channelId: string,
    messageId: string,
    emoji: string,
    ack?: (response: { ok: boolean; reactions?: unknown; error?: string }) => void,
  ): void {
    this.socket?.emit(SOCKET_EVENTS.REACTION_TOGGLE, { channelId, messageId, emoji }, ack);
  }

  joinDm(conversationId: string): void {
    const added = this.dmRooms.join(conversationId);
    if (added && this.state === "connected") {
      this.socket?.emit(SOCKET_EVENTS.DM_JOIN, { conversationId });
    }
  }

  leaveDm(conversationId: string): void {
    const removed = this.dmRooms.leave(conversationId);
    if (removed && this.state === "connected") {
      this.socket?.emit(SOCKET_EVENTS.DM_LEAVE, { conversationId });
    }
  }

  sendDmMessage(
    conversationId: string,
    input: {
      content: string;
      replyToMessageId?: string | null;
      parentId?: string | null;
      quotedMessageIds?: string[];
      clientMessageId: string;
      attachmentIds?: string[];
      attachmentSpoilers?: boolean[];
    },
    ack?: (response: { ok: boolean; message?: unknown; error?: string }) => void,
  ): void {
    if (!this.socket) {
      ack?.({ ok: false, error: "disconnected" });
      return;
    }
    const timeout = window.setTimeout(() => ack?.({ ok: false, error: "timeout" }), 15_000);
    this.socket.emit(
      SOCKET_EVENTS.DM_MESSAGE_SEND,
      {
        conversationId,
        content: input.content,
        replyToMessageId: input.replyToMessageId ?? null,
        parentId: input.parentId ?? null,
        quotedMessageIds: input.quotedMessageIds ?? [],
        clientMessageId: input.clientMessageId,
        attachmentIds: input.attachmentIds ?? [],
        attachmentSpoilers: input.attachmentSpoilers ?? [],
      },
      (response: { ok: boolean; message?: unknown; error?: string }) => {
        window.clearTimeout(timeout);
        ack?.(response);
      },
    );
  }

  dmTypingStart(conversationId: string): void {
    this.socket?.emit(SOCKET_EVENTS.DM_TYPING_START, { conversationId });
  }

  dmTypingStop(conversationId: string): void {
    this.socket?.emit(SOCKET_EVENTS.DM_TYPING_STOP, { conversationId });
  }

  toggleDmReaction(
    messageId: string,
    emoji: string,
    ack?: (response: { ok: boolean; reactions?: unknown; error?: string }) => void,
  ): void {
    this.socket?.emit(SOCKET_EVENTS.DM_REACTION_TOGGLE, { messageId, emoji }, ack);
  }

  onUpdateProgress(listener: (progress: UpdateProgressDTO) => void): () => void {
    const handler = (progress: UpdateProgressDTO) => listener(progress);
    this.socket?.on(SOCKET_EVENTS.UPDATE_PROGRESS, handler);
    return () => {
      this.socket?.off(SOCKET_EVENTS.UPDATE_PROGRESS, handler);
    };
  }
}

export type SocketState = "disconnected" | "connecting" | "connected" | "error";
export const socketManager = new SocketManager();
