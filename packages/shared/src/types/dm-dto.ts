import type {
  ContactStatus,
  DmConversationType,
  DmHistoryVisibility,
  DmMemberRole,
  DmMessageType,
  DmNotificationMode,
  DmRequestStatus,
  DmSystemKind,
} from "../constants/dm.js";
import type { ConversationSecurityMode } from "../constants/security.js";
import type { MediaAttachmentDTO } from "./media-dto.js";
import type { ProfileRelationshipState } from "./profile-dto.js";

export interface DmUserSummaryDTO {
  id: string;
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
  customStatus: string | null;
  presenceStatus: string | null;
  nickname: string | null;
}

export interface DmReactionDTO {
  emoji: string;
  emojiUnified: string;
  count: number;
  reactedByMe: boolean;
  userIds: string[];
}

export interface DmReplyPreviewDTO {
  id: string;
  senderId: string;
  senderName: string;
  content: string | null;
  unavailable: boolean;
}

export interface DmQuotationDTO {
  quotedMessageId: string;
  sortOrder: number;
  snapshotExcerpt: string;
  snapshotAuthorId: string;
  snapshotAuthorName: string;
  unavailable: boolean;
}

export interface DmThreadSummaryDTO {
  replyCount: number;
  lastReplyAt: string | null;
  followedByMe: boolean;
}

export interface DmForwardMetaDTO {
  fromMessageId: string | null;
  fromSenderName: string | null;
  withAttribution: boolean;
}

export interface DmMessageRevisionDTO {
  id: string;
  messageId: string;
  revisionNumber: number;
  editorId: string;
  editor: DmUserSummaryDTO | null;
  content: string;
  createdAt: string;
}

export interface DmCapabilitiesDTO {
  editingEnabled: boolean;
  editWindowSeconds: number;
  editHistoryEnabled: boolean;
  editHistoryVisibility: "conversation" | "author_admins";
  threadsEnabled: boolean;
  forwardingEnabled: boolean;
  multiSelectLimit: number;
  spoilersEnabled: boolean;
  maxRevisions: number;
}

export interface DmMessageDTO {
  id: string;
  conversationId: string;
  senderId: string;
  sender: DmUserSummaryDTO | null;
  type: DmMessageType;
  systemKind: DmSystemKind | null;
  content: string;
  replyTo: DmReplyPreviewDTO | null;
  parentId: string | null;
  quotations: DmQuotationDTO[];
  thread: DmThreadSummaryDTO | null;
  forward: DmForwardMetaDTO | null;
  reactions: DmReactionDTO[];
  attachments: MediaAttachmentDTO[];
  temporary?: import("./composer-dto.js").TemporaryPolicyDTO | null;
  editedAt: string | null;
  revisionCount: number;
  version: number;
  deletedAt: string | null;
  deletedForEveryone: boolean;
  hiddenForMe: boolean;
  pinnedByMe?: boolean;
  savedByMe?: boolean;
  clientMessageId: string | null;
  sequence: string;
  createdAt: string;
  deliveryState?: "pending" | "sent" | "delivered" | "read" | "failed";
  readByCount?: number;
}

export interface DmMessagePageDTO {
  messages: DmMessageDTO[];
  hasMore: boolean;
  nextCursor: string | null;
}

export interface DmConversationListItemDTO {
  id: string;
  type: DmConversationType;
  securityMode: ConversationSecurityMode;
  name: string | null;
  iconUrl: string | null;
  peer: DmUserSummaryDTO | null;
  /** Active members for group composite avatars / fallback titles (excluding viewer when possible). */
  memberPreviews: DmUserSummaryDTO[];
  memberCount: number;
  lastMessage: {
    id: string;
    content: string;
    senderId: string;
    createdAt: string;
    isDraft: boolean;
  } | null;
  draftPreview: string | null;
  unreadCount: number;
  importantUnreadCount: number;
  mutedUntil: string | null;
  pinnedAt: string | null;
  archivedAt: string | null;
  notificationMode: DmNotificationMode;
  isRequest: boolean;
  requestStatus: DmRequestStatus | null;
  lastMessageAt: string | null;
  updatedAt: string;
}

export interface DmConversationDetailDTO extends DmConversationListItemDTO {
  members: Array<{
    userId: string;
    role: DmMemberRole;
    joinedAt: string;
    user: DmUserSummaryDTO;
  }>;
  ownerId: string | null;
  historyVisibility: DmHistoryVisibility;
  sharedWorkspaces: Array<{ id: string; name: string }>;
  blockedByMe: boolean;
  blockedMe: boolean;
  canSend: boolean;
  sendBlockedReason: string | null;
}

export interface DmConversationPageDTO {
  conversations: DmConversationListItemDTO[];
  hasMore: boolean;
  nextCursor: string | null;
}

export interface DmRequestDTO {
  id: string;
  conversationId: string;
  fromUser: DmUserSummaryDTO;
  status: DmRequestStatus;
  preview: string | null;
  createdAt: string;
}

export interface ContactDTO {
  id: string;
  userId: string;
  user: DmUserSummaryDTO;
  status: ContactStatus;
  direction: "outgoing" | "incoming" | "accepted";
  createdAt: string;
}

/** Privacy-filtered identity summary used only for authenticated account discovery. */
export interface GlobalUserSearchResultDTO {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  presence: string | null;
  customStatus: string | null;
  mutualWorkspaceCount: number;
  relationship: ProfileRelationshipState;
  canSendContactRequest: boolean;
  canSendMessageRequest: boolean;
  canOpenConversation: boolean;
}

export interface GlobalUserSearchPageDTO {
  users: GlobalUserSearchResultDTO[];
  nextCursor: string | null;
}

export interface DmDraftDTO {
  conversationId: string;
  content: string;
  replyToMessageId: string | null;
  updatedAt: string;
}

export interface DmPinnedMessageDTO {
  id: string;
  messageId: string;
  conversationId: string;
  pinnedById: string;
  preview: string;
  createdAt: string;
}

export interface DmSavedMessageDTO {
  id: string;
  messageId: string;
  conversationId: string;
  note: string | null;
  preview: string;
  unavailable: boolean;
  createdAt: string;
}

export interface DmSearchHitDTO {
  messageId: string;
  conversationId: string;
  conversationName: string | null;
  sender: DmUserSummaryDTO;
  preview: string;
  createdAt: string;
}

export interface DmUnreadBucketDTO {
  conversationId: string;
  unreadCount: number;
  importantUnreadCount: number;
}

export interface DmTypingDTO {
  conversationId: string;
  userIds: string[];
}
