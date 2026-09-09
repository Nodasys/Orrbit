import type {
  ConversationAssignmentUpdateDTO,
  ConversationLabelsUpdateDTO,
  ConversationMessageDTO,
  ConversationPriorityUpdateDTO,
  ConversationStatusUpdateDTO,
  MessageDTO,
  NotificationDTO,
  ReactionUpdatedDTO,
  SyncEventDTO,
  ThreadSummaryUpdateDTO,
  UnreadSummaryDTO,
  UpdateProgressDTO,
  VoiceCallDTO,
  VoiceChannelPresenceDTO,
  VoiceModerationResultDTO,
} from "@orrbit/shared";
import { SOCKET_EVENTS } from "@orrbit/shared";
import type { Server as IOServer } from "socket.io";

/**
 * Thin indirection over the Socket.IO server so services (REST or socket
 * handlers) can broadcast realtime events without importing socket wiring.
 * The server instance is registered once during bootstrap.
 */

let io: IOServer | null = null;

export function registerIO(server: IOServer): void {
  io = server;
}

export function getIO(): IOServer | null {
  return io;
}

export const channelRoom = (channelId: string): string => `channel:${channelId}`;
export const threadRoom = (threadRootMessageId: string): string => `thread:${threadRootMessageId}`;
export const conversationRoom = (conversationId: string): string =>
  `conversation:${conversationId}`;
export const workspaceRoom = (workspaceId: string): string => `workspace:${workspaceId}`;
export const userRoom = (userId: string): string => `user:${userId}`;

export function emitMessageNew(channelId: string, message: MessageDTO): void {
  io?.to(channelRoom(channelId)).emit(SOCKET_EVENTS.MESSAGE_NEW, message);
}

export function emitMessageUpdated(channelId: string, message: MessageDTO): void {
  io?.to(channelRoom(channelId)).emit(SOCKET_EVENTS.MESSAGE_UPDATED, message);
}

export function emitMessageDeleted(channelId: string, messageId: string): void {
  io?.to(channelRoom(channelId)).emit(SOCKET_EVENTS.MESSAGE_DELETED, {
    channelId,
    messageId,
  });
}

export function emitMessagePinUpdated(
  channelId: string,
  payload: { messageId: string; pinned: boolean; pinnedById?: string },
): void {
  io?.to(channelRoom(channelId)).emit(SOCKET_EVENTS.MESSAGE_PIN_UPDATED, payload);
}

export function emitMessageSaveUpdated(
  userId: string,
  payload: { messageId: string; saved: boolean },
): void {
  io?.to(userRoom(userId)).emit(SOCKET_EVENTS.MESSAGE_SAVE_UPDATED, payload);
}

export function emitThreadReplyNew(threadRootMessageId: string, message: MessageDTO): void {
  io?.to(threadRoom(threadRootMessageId)).emit(SOCKET_EVENTS.THREAD_REPLY_NEW, message);
}

export function emitThreadSummaryUpdated(update: ThreadSummaryUpdateDTO): void {
  io?.to(channelRoom(update.channelId)).emit(SOCKET_EVENTS.THREAD_SUMMARY_UPDATED, update);
  io?.to(threadRoom(update.threadRootMessageId)).emit(SOCKET_EVENTS.THREAD_SUMMARY_UPDATED, update);
}

export function emitReactionUpdated(update: ReactionUpdatedDTO): void {
  io?.to(channelRoom(update.channelId)).emit(SOCKET_EVENTS.REACTION_UPDATED, update);
  if (update.threadRootMessageId) {
    io?.to(threadRoom(update.threadRootMessageId)).emit(SOCKET_EVENTS.REACTION_UPDATED, update);
  }
}

export function emitConversationMessageNew(
  conversationId: string,
  message: ConversationMessageDTO,
): void {
  io?.to(conversationRoom(conversationId)).emit(SOCKET_EVENTS.CONVERSATION_MESSAGE_NEW, message);
}

export function emitConversationMessageUpdated(
  conversationId: string,
  message: ConversationMessageDTO,
): void {
  io?.to(conversationRoom(conversationId)).emit(
    SOCKET_EVENTS.CONVERSATION_MESSAGE_UPDATED,
    message,
  );
}

export function emitConversationStatusUpdated(update: ConversationStatusUpdateDTO): void {
  io?.to(conversationRoom(update.conversationId)).emit(
    SOCKET_EVENTS.CONVERSATION_STATUS_UPDATED,
    update,
  );
}

export function emitConversationAssignmentUpdated(update: ConversationAssignmentUpdateDTO): void {
  io?.to(conversationRoom(update.conversationId)).emit(
    SOCKET_EVENTS.CONVERSATION_ASSIGNMENT_UPDATED,
    update,
  );
}

export function emitConversationPriorityUpdated(update: ConversationPriorityUpdateDTO): void {
  io?.to(conversationRoom(update.conversationId)).emit(
    SOCKET_EVENTS.CONVERSATION_PRIORITY_UPDATED,
    update,
  );
}

export function emitConversationLabelsUpdated(update: ConversationLabelsUpdateDTO): void {
  io?.to(conversationRoom(update.conversationId)).emit(
    SOCKET_EVENTS.CONVERSATION_LABELS_UPDATED,
    update,
  );
}

export function emitUpdateProgress(userId: string, progress: UpdateProgressDTO): void {
  io?.to(userRoom(userId)).emit(SOCKET_EVENTS.UPDATE_PROGRESS, progress);
}

export function emitNotificationCreated(
  userId: string,
  notification: NotificationDTO & { desktop?: boolean; sound?: boolean },
): void {
  io?.to(userRoom(userId)).emit(SOCKET_EVENTS.NOTIFICATION_CREATED, notification);
}

export function emitNotificationRead(userId: string, notificationIds: string[]): void {
  io?.to(userRoom(userId)).emit(SOCKET_EVENTS.NOTIFICATION_READ, { notificationIds });
}

export function emitNotificationDismissed(userId: string, notificationId: string): void {
  io?.to(userRoom(userId)).emit(SOCKET_EVENTS.NOTIFICATION_DISMISSED, { notificationId });
}

export function emitToUser(userId: string, event: string, payload: unknown): void {
  io?.to(userRoom(userId)).emit(event, payload);
}

/** Force-disconnect all sockets for a user (session revoke / account disable). */
export async function disconnectUserSockets(
  userId: string,
  reason = "session_revoked",
): Promise<void> {
  const server = io;
  if (!server) return;
  const sockets = await server.in(userRoom(userId)).fetchSockets();
  for (const socket of sockets) {
    socket.emit(SOCKET_EVENTS.SESSION_FORCE_DISCONNECT, { reason });
    socket.disconnect(true);
  }
}

/** Disconnect sockets whose handshake session matches a revoked session id. */
export async function disconnectSessionSockets(
  sessionId: string,
  reason = "session_revoked",
): Promise<void> {
  const server = io;
  if (!server) return;
  for (const socket of await server.fetchSockets()) {
    if (socket.data.sessionId === sessionId) {
      socket.emit(SOCKET_EVENTS.SESSION_FORCE_DISCONNECT, { reason });
      socket.disconnect(true);
    }
  }
}

export function emitVoicePresenceUpdated(
  viewerIds: string[],
  presence: VoiceChannelPresenceDTO,
): void {
  for (const userId of viewerIds) {
    io?.to(userRoom(userId)).emit(SOCKET_EVENTS.VOICE_PRESENCE_UPDATED, presence);
  }
}

export function emitVoiceCallUpdated(viewerIds: string[], call: VoiceCallDTO): void {
  for (const userId of viewerIds) {
    io?.to(userRoom(userId)).emit(SOCKET_EVENTS.VOICE_CALL_UPDATED, call);
  }
}

export function emitIncomingVoiceCall(userId: string, call: VoiceCallDTO): void {
  io?.to(userRoom(userId)).emit(SOCKET_EVENTS.VOICE_CALL_INCOMING, call);
}

export function emitVoiceModerationUpdated(userId: string, result: VoiceModerationResultDTO): void {
  io?.to(userRoom(userId)).emit(SOCKET_EVENTS.VOICE_MODERATION_UPDATED, result);
}

export function emitUnreadStateUpdated(userId: string, summary: UnreadSummaryDTO): void {
  io?.to(userRoom(userId)).emit(SOCKET_EVENTS.UNREAD_STATE_UPDATED, summary);
}

export function emitPresenceUpdated(payload: {
  userId: string;
  presenceStatus: string;
  isConnected: boolean;
  lastSeenAt: string | null;
  revision?: number;
  viewerIds: string[];
}): void {
  for (const viewerId of payload.viewerIds) {
    io?.to(userRoom(viewerId)).emit(
      SOCKET_EVENTS.PRESENCE_UPDATED,
      presenceEventForViewer(payload, viewerId),
    );
  }
}

export function presenceEventForViewer(
  payload: {
    userId: string;
    presenceStatus: string;
    isConnected: boolean;
    lastSeenAt: string | null;
    revision?: number;
  },
  viewerId: string,
) {
  const invisible = viewerId !== payload.userId && payload.presenceStatus === "invisible";
  return {
    userId: payload.userId,
    presenceStatus: invisible ? "offline" : payload.presenceStatus,
    isConnected: invisible ? false : payload.isConnected,
    lastSeenAt: viewerId === payload.userId ? payload.lastSeenAt : null,
    revision: payload.revision ?? 0,
  };
}

/** Public profile fields changed — clients refetch compact/full cards. Never includes email/notes. */
export function emitProfileUpdated(payload: {
  userId: string;
  displayName?: string;
  avatarUrl?: string | null;
  username?: string | null;
}): void {
  io?.emit(SOCKET_EVENTS.PROFILE_UPDATED, {
    userId: payload.userId,
    displayName: payload.displayName,
    avatarUrl: payload.avatarUrl,
    username: payload.username,
  });
}

/** Safe public status changed — clients should refetch /status (no infra payload). */
export function emitStatusUpdated(): void {
  io?.emit(SOCKET_EVENTS.STATUS_UPDATED, { updatedAt: new Date().toISOString() });
}

export function emitDurableSyncEvent(event: SyncEventDTO): void {
  const room =
    event.scopeKind === "workspace" ? workspaceRoom(event.scopeId) : userRoom(event.scopeId);
  io?.to(room).emit(SOCKET_EVENTS.SYNC_EVENT, event);
}

export function emitFeatureFlagsChanged(payload: { revision: number; critical: boolean }): void {
  io?.emit(SOCKET_EVENTS.FEATURE_FLAGS_CHANGED, {
    ...payload,
    changedAt: new Date().toISOString(),
  });
}

export function revokeWorkspaceRoom(userId: string, workspaceId: string): void {
  void io?.in(userRoom(userId)).socketsLeave(workspaceRoom(workspaceId));
}
