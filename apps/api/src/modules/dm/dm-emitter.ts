import type {
  ContactDTO,
  DmConversationDetailDTO,
  DmConversationListItemDTO,
  DmMessageDTO,
  DmRequestDTO,
  DmTypingDTO,
} from "@orrbit/shared";
import type { ProfileRelationshipState } from "@orrbit/shared";
import { SOCKET_EVENTS } from "@orrbit/shared";
import { getIO } from "../../websocket/emitter.js";

export const dmRoom = (conversationId: string): string => `dm:${conversationId}`;

function emitToUser(userId: string, event: string, payload: unknown): void {
  getIO()?.to(`user:${userId}`).emit(event, payload);
}

function emitToDm(conversationId: string, event: string, payload: unknown): void {
  getIO()?.to(dmRoom(conversationId)).emit(event, payload);
}

export function emitDmConversationCreated(
  userId: string,
  conversation: DmConversationDetailDTO | DmConversationListItemDTO,
): void {
  emitToUser(userId, SOCKET_EVENTS.DM_CONVERSATION_CREATED, conversation);
}

export function emitDmConversationUpdated(
  userId: string,
  conversation: DmConversationDetailDTO | DmConversationListItemDTO,
): void {
  emitToUser(userId, SOCKET_EVENTS.DM_CONVERSATION_UPDATED, conversation);
  emitToDm(conversation.id, SOCKET_EVENTS.DM_CONVERSATION_UPDATED, conversation);
}

export function emitDmMessageCreated(
  conversationId: string,
  message: DmMessageDTO,
  memberUserIds: string[] = [],
): void {
  getIO()
    ?.to([dmRoom(conversationId), ...memberUserIds.map((userId) => `user:${userId}`)])
    .emit(SOCKET_EVENTS.DM_MESSAGE_CREATED, message);
}

export function emitDmMessageUpdated(conversationId: string, message: DmMessageDTO): void {
  emitToDm(conversationId, SOCKET_EVENTS.DM_MESSAGE_UPDATED, message);
}

export function emitDmMessageDeleted(
  conversationId: string,
  payload: { messageId: string; forEveryone: boolean; userId?: string },
): void {
  emitToDm(conversationId, SOCKET_EVENTS.DM_MESSAGE_DELETED, payload);
}

export function emitDmReactionUpdated(
  conversationId: string,
  payload: { messageId: string; reactions: DmMessageDTO["reactions"] },
): void {
  emitToDm(conversationId, SOCKET_EVENTS.DM_REACTION_UPDATED, payload);
}

export function emitDmReadStateUpdated(
  conversationId: string,
  payload: {
    userId: string;
    lastReadMessageId: string;
    unreadCount: number;
    importantUnreadCount: number;
  },
): void {
  emitToDm(conversationId, SOCKET_EVENTS.DM_READ_STATE_UPDATED, payload);
}

export function emitDmTyping(conversationId: string, started: boolean, payload: DmTypingDTO): void {
  emitToDm(
    conversationId,
    started ? SOCKET_EVENTS.DM_TYPING_STARTED : SOCKET_EVENTS.DM_TYPING_STOPPED,
    payload,
  );
}

export function emitDmRequestCreated(userId: string, request: DmRequestDTO): void {
  emitToUser(userId, SOCKET_EVENTS.DM_REQUEST_CREATED, request);
}

export function emitDmRequestAccepted(userIds: string[], request: DmRequestDTO): void {
  for (const userId of userIds) {
    emitToUser(userId, SOCKET_EVENTS.DM_REQUEST_ACCEPTED, request);
  }
}

export function emitDmRequestDeclined(userIds: string[], request: DmRequestDTO): void {
  for (const userId of userIds) {
    emitToUser(userId, SOCKET_EVENTS.DM_REQUEST_DECLINED, request);
  }
}

export function emitDmContactUpdated(userId: string, contact: ContactDTO): void {
  emitToUser(userId, SOCKET_EVENTS.DM_CONTACT_UPDATED, contact);
}

export function emitDmRelationshipUpdated(
  userId: string,
  payload: { peerId: string; relationship: ProfileRelationshipState },
): void {
  emitToUser(userId, SOCKET_EVENTS.DM_RELATIONSHIP_UPDATED, payload);
}

export function emitDmBlockUpdated(
  userId: string,
  payload: { peerId: string; blocked: boolean },
): void {
  emitToUser(userId, SOCKET_EVENTS.DM_BLOCK_UPDATED, payload);
}

export function emitDmGroupUpdated(conversationId: string, payload: unknown): void {
  emitToDm(conversationId, SOCKET_EVENTS.DM_GROUP_UPDATED, payload);
}

export function emitDmGroupMemberAdded(conversationId: string, payload: unknown): void {
  emitToDm(conversationId, SOCKET_EVENTS.DM_GROUP_MEMBER_ADDED, payload);
}

export function emitDmGroupMemberRemoved(conversationId: string, payload: unknown): void {
  emitToDm(conversationId, SOCKET_EVENTS.DM_GROUP_MEMBER_REMOVED, payload);
}

export function emitDmPinUpdated(
  conversationId: string,
  payload: { messageId: string; pinned: boolean; pinnedById?: string },
): void {
  emitToDm(conversationId, SOCKET_EVENTS.DM_PIN_UPDATED, payload);
}

export function emitDmSaveUpdated(
  userId: string,
  payload: { messageId: string; saved: boolean },
): void {
  emitToUser(userId, SOCKET_EVENTS.DM_SAVE_UPDATED, payload);
}

export function emitDmThreadSummaryUpdated(
  conversationId: string,
  payload: {
    rootMessageId: string;
    replyCount: number;
    lastReplyAt: string | null;
  },
): void {
  emitToDm(conversationId, SOCKET_EVENTS.DM_THREAD_SUMMARY_UPDATED, payload);
}

export function emitDmThreadReplyCreated(
  conversationId: string,
  payload: { rootMessageId: string; message: DmMessageDTO },
): void {
  emitToDm(conversationId, SOCKET_EVENTS.DM_THREAD_REPLY_CREATED, payload);
}
