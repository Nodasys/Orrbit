import type {
  ConversationKind,
  ConversationMessageType,
  ConversationPriority,
  ConversationSource,
  ConversationStatus,
  WorkflowColorKey,
} from "../constants/conversations.js";
import type { ChannelType, PresenceStatus } from "../constants/limits.js";
import type {
  ActivityState,
  DisplayPresenceStatus,
  ManualPresenceStatus,
  UserPresenceStatus,
} from "../constants/presence.js";
import type { WorkspaceRoleName } from "../constants/roles.js";
import type { ChannelKind } from "../constants/voice.js";

/** Serialized shapes returned by the API and emitted over sockets. */

export interface UserDTO {
  id: string;
  email: string;
  displayName: string;
  username: string | null;
  avatarUrl: string | null;
  jobTitle: string | null;
  phone: string | null;
  company: string | null;
  location: string | null;
  emailVerified: boolean;
  twoFactorEnabled: boolean;
  usernameChangeAvailableAt: string | null;
  accountState:
    | "pending_verification"
    | "pending_approval"
    | "active"
    | "disabled"
    | "locked"
    | "suspended"
    | "deletion_pending"
    | "deleted"
    | "anonymized";
  onboardingVersion: number;
  onboardingCompletedAt: string | null;
  createdAt: string;
}

export interface UsernameCheckResult {
  valid: boolean;
  available: boolean;
  username: string;
  normalizedUsername: string;
  reason?: string | null;
  suggestions?: string[];
}

export interface ProfileDTO extends UserDTO {
  biography: string | null;
  profileBannerUrl: string | null;
  customStatus: string | null;
  statusExpiresAt: string | null;
  timeZone: string | null;
  websiteUrl: string | null;
  socialLinks: string[];
  recoveryEmail: string | null;
  pendingEmail: string | null;
  disabledAt: string | null;
  updatedAt: string;
}

export interface UserSessionDTO {
  id: string;
  name: string;
  userAgent: string | null;
  platform: string | null;
  ipAddress: string | null;
  trusted: boolean;
  lastActiveAt: string;
  revokedAt: string | null;
  createdAt: string;
  isCurrent?: boolean;
}

export interface WorkspaceMemberDTO {
  id: string;
  role: WorkspaceRoleName;
  customRoleId: string | null;
  customPermissions?: Record<string, boolean> | null;
  user: UserDTO;
  workspaceDisplayName: string | null;
  presenceStatus: DisplayPresenceStatus;
  isConnected: boolean;
  lastSeenAt: string | null;
  /** Membership join date; null when the subject's privacy hides it from the viewer. */
  createdAt: string | null;
  updatedAt: string;
}

export interface UserPresenceDTO {
  manualStatus: ManualPresenceStatus;
  effectiveStatus: DisplayPresenceStatus;
  activityState: ActivityState;
  isConnected: boolean;
  updatedAt: string | null;
  /** Monotonic server revision for stale-response protection. */
  revision?: number;
  /** @deprecated Use manualStatus */
  status?: UserPresenceStatus;
  /** @deprecated Use effectiveStatus */
  displayStatus?: DisplayPresenceStatus;
}

export interface WorkspaceRoleDefinitionDTO {
  id: string;
  workspaceId: string;
  name: string;
  color: string;
  sortOrder: number;
  permissions: Record<string, boolean>;
  memberCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface AuditEventDTO {
  id: string;
  actorId: string | null;
  actorDisplayName: string | null;
  actorAvatarUrl: string | null;
  workspaceId: string | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export type LinkPreviewStatus = "pending" | "ready" | "failed" | "unsupported";

export interface LinkPreviewDTO {
  id: string;
  url: string;
  domain: string | null;
  title: string | null;
  description: string | null;
  imageUrl: string | null;
  faviconUrl: string | null;
  status: LinkPreviewStatus;
}

export interface DataExportJobDTO {
  id: string;
  status: "pending" | "processing" | "ready" | "failed" | "expired";
  sections: string[];
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
  downloadAvailable: boolean;
}

export interface SettingsCapabilitiesDTO {
  available: {
    profile: true;
    password: true;
    sessions: true;
    notifications: true;
    localJsonExport: true;
    twoFactorAuthentication: true;
  };
  unavailable: Record<string, { available: false; reason: string }>;
}

export interface AuthTokensDTO {
  accessToken: string;
  refreshToken: string;
  sessionId: string;
}

export interface AuthResultDTO {
  user: UserDTO;
  tokens?: AuthTokensDTO;
  emailVerificationRequired?: boolean;
  requires2fa?: boolean;
  challengeToken?: string;
  pendingApproval?: boolean;
  invitationWorkspaceId?: string;
  compatibility?: import("../constants/compatibility.js").CompatibilityDTO;
}

export interface TwoFactorSetupResultDTO {
  otpauthUrl: string;
  secret: string;
}

export interface TwoFactorVerifyResultDTO {
  recoveryCodes: string[];
}

export interface WorkspaceDTO {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  iconUrl: string | null;
  visibility: "private" | "internal";
  conversationsEnabled: boolean;
  foldersEnabled: boolean;
  ownerId: string;
  lifecycleState?: "active" | "deletion_pending" | "deleting" | "deleted";
  deletionScheduledAt?: string | null;
  role: WorkspaceRoleName;
  effectivePermissions?: string[];
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceInviteDTO {
  id: string;
  workspaceId: string;
  code: string;
  createdBy: {
    id: string;
    displayName: string;
  };
  expiresAt: string | null;
  maxUses: number | null;
  usesCount: number;
  revokedAt: string | null;
  createdAt: string;
}

export interface InvitePreviewDTO {
  workspaceName: string;
  workspaceIconUrl: string | null;
  memberCount: number;
  expired: boolean;
  revoked: boolean;
  maxUsesReached: boolean;
}

export interface ChannelDTO {
  id: string;
  workspaceId: string;
  name: string;
  topic: string | null;
  type: ChannelType;
  kind: ChannelKind;
  categoryId: string | null;
  position: number;
  userLimit: number | null;
  voiceBitrate: number;
  voiceRegion: string | null;
  videoEnabled: boolean;
  screenShareEnabled: boolean;
  textChannelId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ChannelCategoryDTO {
  id: string;
  workspaceId: string;
  name: string;
  position: number;
  createdAt: string;
  updatedAt: string;
}

export interface MessageAuthorDTO {
  id: string;
  displayName: string;
  avatarUrl: string | null;
}

export interface MessageMentionDTO {
  userId: string;
  displayName: string;
}

export interface MessageChannelReferenceDTO {
  channelId: string;
  name: string;
  accessible: boolean;
}

export type MessageDeliveryState = "sending" | "sent" | "failed";
export type MessageContentType = "text" | "gif" | "system";

export interface GifEmbedDTO {
  provider: string;
  providerGifId: string | null;
  internalGifId?: string | null;
  title: string | null;
  originalUrl: string;
  previewUrl: string;
  width: number | null;
  height: number | null;
  attribution?: GifAttributionDTO | null;
}

export interface MessageReplyPreviewDTO {
  id: string;
  author: MessageAuthorDTO;
  type: MessageContentType;
  content: string | null;
  deleted: boolean;
}

export interface MessageQuotationDTO {
  quotedMessageId: string;
  sortOrder: number;
  snapshotExcerpt: string;
  snapshotAuthorId: string;
  snapshotAuthorName: string;
  unavailable: boolean;
}

export interface MessageForwardMetaDTO {
  fromMessageId: string | null;
  fromAuthorName: string | null;
  withAttribution: boolean;
}

export interface MessageRevisionDTO {
  id: string;
  messageId: string;
  revisionNumber: number;
  editorId: string;
  editor: MessageAuthorDTO | null;
  content: string;
  createdAt: string;
}

export interface ChannelPinnedMessageDTO {
  id: string;
  messageId: string;
  channelId: string;
  pinnedById: string;
  preview: string;
  createdAt: string;
}

export interface ChannelSavedMessageDTO {
  id: string;
  messageId: string;
  channelId: string;
  note: string | null;
  preview: string;
  unavailable: boolean;
  createdAt: string;
}

export interface ReactionSummaryDTO {
  emoji: string;
  emojiUnified: string;
  count: number;
  reactedByCurrentUser: boolean;
  recentUsers?: MessageAuthorDTO[];
}

export interface ThreadSummaryDTO {
  replyCount: number;
  lastReplyAt: string | null;
  unreadCount: number;
  participants: MessageAuthorDTO[];
}

export interface MessageDTO {
  id: string;
  version?: number;
  channelId: string;
  parentId: string | null;
  replyToMessageId: string | null;
  replyTo: MessageReplyPreviewDTO | null;
  quotations: MessageQuotationDTO[];
  forward: MessageForwardMetaDTO | null;
  type: MessageContentType;
  content: string;
  author: MessageAuthorDTO;
  isEdited: boolean;
  revisionCount: number;
  mentions: MessageMentionDTO[];
  channelReferences: MessageChannelReferenceDTO[];
  linkPreviews?: LinkPreviewDTO[];
  gifEmbed?: GifEmbedDTO | null;
  reactions: ReactionSummaryDTO[];
  attachments: import("./media-dto.js").MediaAttachmentDTO[];
  temporary?: import("./composer-dto.js").TemporaryPolicyDTO | null;
  thread: ThreadSummaryDTO | null;
  pinnedByMe?: boolean;
  savedByMe?: boolean;
  deliveryState?: MessageDeliveryState;
  clientTempId?: string;
  clientMessageId?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ThreadSummaryUpdateDTO {
  channelId: string;
  threadRootMessageId: string;
  replyCount: number;
  lastReplyAt: string | null;
  participants: MessageAuthorDTO[];
}

export interface ReactionUpdatedDTO {
  messageId: string;
  channelId: string;
  threadRootMessageId: string | null;
  reactions: ReactionSummaryDTO[];
}

export interface ThreadTypingUpdateDTO {
  channelId: string;
  threadRootMessageId: string;
  userId: string;
  displayName: string;
  isTyping: boolean;
}

export interface UserEmojiUsageDTO {
  emoji: string;
  emojiUnified: string;
  useCount: number;
  lastUsedAt: string;
}

export interface MessagePageDTO {
  messages: MessageDTO[];
  hasMore: boolean;
  nextCursor: string | null;
}

export interface PresenceDTO {
  userId: string;
  status: PresenceStatus;
}

export interface TypingUpdateDTO {
  channelId: string;
  userId: string;
  displayName: string;
  isTyping: boolean;
}

export interface ChannelMembershipEventDTO {
  channelId: string;
  userId: string;
  displayName: string;
}

export interface ConversationUserDTO {
  id: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
  jobTitle: string | null;
  phone: string | null;
  company: string | null;
  location: string | null;
}

export interface TeamDTO {
  id: string;
  workspaceId: string;
  name: string;
  description: string | null;
  colorKey: WorkflowColorKey;
  members: ConversationUserDTO[];
  createdAt: string;
  updatedAt: string;
}

export interface LabelDTO {
  id: string;
  workspaceId: string;
  name: string;
  colorKey: WorkflowColorKey;
  createdAt: string;
  updatedAt: string;
}

export interface FolderDTO {
  id: string;
  workspaceId: string;
  name: string;
  sortOrder: number;
  conversationCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface ConversationParticipantDTO {
  user: ConversationUserDTO;
  unreadCount: number;
  lastReadAt: string | null;
  createdAt: string;
}

export interface ConversationAssignmentDTO {
  user: ConversationUserDTO | null;
  team: TeamDTO | null;
}

export interface ConversationMentionDTO {
  id: string;
  conversationId: string;
  messageId: string;
  userId: string;
  createdAt: string;
}

export interface ConversationMessageDTO {
  id: string;
  conversationId: string;
  type: ConversationMessageType;
  content: string;
  author: ConversationUserDTO;
  mentions: ConversationMentionDTO[];
  isEdited: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ConversationSummaryDTO {
  id: string;
  workspaceId: string;
  title: string;
  description: string | null;
  kind: ConversationKind;
  source: ConversationSource;
  status: ConversationStatus;
  priority: ConversationPriority;
  createdBy: ConversationUserDTO;
  assignment: ConversationAssignmentDTO;
  folder: FolderDTO | null;
  channel: ChannelDTO | null;
  labels: LabelDTO[];
  participantCount: number;
  unreadCount: number;
  privateNoteCount: number;
  lastMessage: ConversationMessageDTO | null;
  lastActivityAt: string;
  dueAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ConversationDTO extends ConversationSummaryDTO {
  participants: ConversationParticipantDTO[];
}

export interface ConversationPageDTO {
  conversations: ConversationSummaryDTO[];
  hasMore: boolean;
  nextCursor: string | null;
}

export interface ConversationMessagePageDTO {
  messages: ConversationMessageDTO[];
  hasMore: boolean;
  nextCursor: string | null;
}

export interface ConversationTypingUpdateDTO {
  conversationId: string;
  userId: string;
  displayName: string;
  isTyping: boolean;
}

export interface ConversationStatusUpdateDTO {
  conversationId: string;
  status: ConversationStatus;
  updatedAt: string;
}

export interface ConversationPriorityUpdateDTO {
  conversationId: string;
  priority: ConversationPriority;
  updatedAt: string;
}

export interface ConversationAssignmentUpdateDTO {
  conversationId: string;
  assignment: ConversationAssignmentDTO;
  updatedAt: string;
}

export interface ConversationLabelsUpdateDTO {
  conversationId: string;
  labels: LabelDTO[];
  updatedAt: string;
}

export type WorkspaceSearchResultType =
  | "message"
  | "channel"
  | "conversation"
  | "member"
  | "link"
  | "file";

export interface WorkspaceSearchHitDTO {
  id: string;
  type: WorkspaceSearchResultType;
  title: string;
  subtitle: string | null;
  excerpt: string | null;
  channelId: string | null;
  channelName: string | null;
  conversationId: string | null;
  messageId: string | null;
  url: string | null;
  authorName: string | null;
  createdAt: string | null;
}

export interface WorkspaceSearchResultDTO {
  hits: WorkspaceSearchHitDTO[];
  nextCursor: string | null;
}

export type GifProviderMode = "disabled" | "internal" | "giphy" | "custom";

export type GifSafeSearchLevel = "strict" | "workplace" | "moderate";

export interface GifAttributionDTO {
  label: string;
  url?: string;
}

export interface GifItemDTO {
  provider: GifProviderMode | "internal" | "giphy" | "custom";
  providerGifId: string;
  internalGifId?: string | null;
  title: string | null;
  originalUrl: string;
  previewUrl: string;
  width: number | null;
  height: number | null;
  attribution?: GifAttributionDTO | null;
}

export interface GifSearchResultDTO {
  gifs: GifItemDTO[];
  nextCursor: string | null;
  source: GifProviderMode;
  gifsEnabled: boolean;
  uploadsEnabled: boolean;
  externalConfigured: boolean;
  externalOperational: boolean;
  message: string | null;
}

export interface WorkspaceGifSettingsDTO {
  gifsEnabled: boolean;
  provider: GifProviderMode;
  safeSearchLevel: GifSafeSearchLevel;
  uploadsEnabled: boolean;
  requireApproval: boolean;
  searchLimitPerMinute: number;
  hourlyRequestCap: number;
  dailyRequestCap: number;
  internalStorageLimitBytes: number;
  storageUsedBytes: number;
  externalApiKeyConfigured: boolean;
  externalApiKeyHint: string | null;
}

export interface WorkspaceGifDTO {
  id: string;
  title: string | null;
  tags: string[];
  mimeType: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  useCount: number;
  isApproved: boolean;
  createdAt: string;
  uploadedById: string;
  previewUrl: string;
  originalUrl: string;
}

export interface WorkspaceGifPageDTO {
  items: WorkspaceGifDTO[];
  nextCursor: string | null;
}

export interface GifFavoriteDTO {
  id: string;
  provider: string;
  providerGifId: string | null;
  internalGifId: string | null;
  gif: GifItemDTO;
  createdAt: string;
}

export interface GifRecentDTO {
  id: string;
  provider: string;
  providerGifId: string | null;
  internalGifId: string | null;
  gif: GifItemDTO;
  usedAt: string;
}

export interface ApiErrorDTO {
  error: {
    code: string;
    message: string;
    field?: string;
    fields?: Record<string, string>;
    details?: unknown;
  };
}
