/**
 * Canonical Socket.IO event names shared between the API and the desktop app.
 * Using constants avoids typos and keeps both sides in sync.
 */
export const SOCKET_EVENTS = {
  // client -> server
  WORKSPACE_JOIN: "workspace:join",
  CHANNEL_JOIN: "channel:join",
  CHANNEL_LEAVE: "channel:leave",
  MESSAGE_SEND: "message:send",
  MESSAGE_TYPING_START: "message:typing:start",
  MESSAGE_TYPING_STOP: "message:typing:stop",
  PRESENCE_UPDATE: "presence:update",
  PRESENCE_MANUAL_UPDATE: "presence:manual:update",
  PRESENCE_ACTIVITY_UPDATE: "presence:activity:update",
  WORKSPACE_MEMBER_PRESENCE_UPDATED: "workspace:member_presence_updated",
  CONVERSATION_JOIN: "conversation:join",
  CONVERSATION_LEAVE: "conversation:leave",
  CONVERSATION_MESSAGE_SEND: "conversation:message:send",
  CONVERSATION_TYPING_START: "conversation:typing:start",
  CONVERSATION_TYPING_STOP: "conversation:typing:stop",
  CONVERSATION_STATUS_UPDATE: "conversation:status:update",
  CONVERSATION_ASSIGNMENT_UPDATE: "conversation:assignment:update",

  // server -> client
  MESSAGE_NEW: "message:new",
  MESSAGE_UPDATED: "message:updated",
  MESSAGE_DELETED: "message:deleted",
  TYPING_UPDATE: "typing:update",
  PRESENCE_UPDATED: "presence:updated",
  CHANNEL_USER_JOINED: "channel:user_joined",
  CHANNEL_USER_LEFT: "channel:user_left",
  CONVERSATION_MESSAGE_NEW: "conversation:message:new",
  CONVERSATION_MESSAGE_UPDATED: "conversation:message:updated",
  CONVERSATION_STATUS_UPDATED: "conversation:status:updated",
  CONVERSATION_ASSIGNMENT_UPDATED: "conversation:assignment:updated",
  CONVERSATION_PRIORITY_UPDATED: "conversation:priority:updated",
  CONVERSATION_LABELS_UPDATED: "conversation:labels:updated",
  CONVERSATION_TYPING_UPDATE: "conversation:typing:update",

  // lifecycle
  ERROR: "orrbit:error",
} as const;

export type SocketEventName =
  (typeof SOCKET_EVENTS)[keyof typeof SOCKET_EVENTS];
