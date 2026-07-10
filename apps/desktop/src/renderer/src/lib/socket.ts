import { io, type Socket } from "socket.io-client";
import {
  SOCKET_EVENTS,
  type AssignConversationInput,
  type ConversationMessageType,
  type ConversationStatus,
  type UserPresenceStatus,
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

  sendMessage(channelId: string, content: string): void {
    this.socket?.emit(SOCKET_EVENTS.MESSAGE_SEND, { channelId, content });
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

  updatePresence(status: UserPresenceStatus): void {
    this.socket?.emit(SOCKET_EVENTS.PRESENCE_UPDATE, { status });
  }
}

export type SocketState = "disconnected" | "connecting" | "connected" | "error";
export const socketManager = new SocketManager();
