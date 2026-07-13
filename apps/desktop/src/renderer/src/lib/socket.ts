import { io, type Socket } from "socket.io-client";
import {
  SOCKET_EVENTS,
  type AssignConversationInput,
  type ConversationMessageType,
  type ConversationStatus,
  type ManualPresenceStatus,
  type UpdateProgressDTO,
} from "@orrbit/shared";
import { config } from "./config.js";

/**
 * Wraps the Socket.IO client. Connects with the current access token and
 * exposes small helpers for the events the app cares about.
 */
class SocketManager {
  private socket: Socket | null = null;
  private state: SocketState = "disconnected";
  private stateListeners = new Set<(state: SocketState) => void>();

  private setState(state: SocketState): void {
    this.state = state;
    for (const listener of this.stateListeners) listener(state);
  }

  connect(accessToken: string): Socket {
    if (this.socket) {
      this.socket.disconnect();
    }
    this.socket = io(config.socketUrl, {
      auth: { token: accessToken },
      transports: ["websocket"],
      autoConnect: true,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 30000,
      randomizationFactor: 0.4,
    });
    this.setState("connecting");
    this.socket.on("connect", () => this.setState("connected"));
    this.socket.on("disconnect", () => this.setState("disconnected"));
    this.socket.on("connect_error", () => this.setState("error"));
    return this.socket;
  }

  disconnect(): void {
    this.socket?.disconnect();
    this.socket = null;
    this.setState("disconnected");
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
    },
    ack?: (response: { ok: boolean; message?: unknown; error?: string }) => void,
  ): void {
    if (!this.socket) {
      ack?.({ ok: false, error: "disconnected" });
      return;
    }
    const timeout = setTimeout(() => ack?.({ ok: false, error: "timeout" }), 15_000);
    this.socket.emit(
      SOCKET_EVENTS.MESSAGE_SEND,
      {
        channelId,
        content: input.content,
        mentionedUserIds: input.mentionedUserIds,
        mentionedChannelIds: input.mentionedChannelIds,
        replyToMessageId: input.replyToMessageId ?? null,
      },
      (response: { ok: boolean; message?: unknown; error?: string }) => {
        clearTimeout(timeout);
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

  updateConversationAssignment(
    conversationId: string,
    assignment: AssignConversationInput,
  ): void {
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
    },
    ack?: (response: { ok: boolean; message?: unknown; error?: string }) => void,
  ): void {
    if (!this.socket) {
      ack?.({ ok: false, error: "disconnected" });
      return;
    }
    const timeout = setTimeout(() => ack?.({ ok: false, error: "timeout" }), 15_000);
    this.socket.emit(
      SOCKET_EVENTS.THREAD_REPLY_SEND,
      { channelId, threadRootMessageId, ...input },
      (response: { ok: boolean; message?: unknown; error?: string }) => {
        clearTimeout(timeout);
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
    this.socket?.emit(
      SOCKET_EVENTS.REACTION_TOGGLE,
      { channelId, messageId, emoji },
      ack,
    );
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
