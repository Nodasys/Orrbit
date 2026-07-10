import type { WorkspaceRoleName } from "../constants/roles.js";
import type { ChannelType, PresenceStatus } from "../constants/limits.js";
import type {
  ActivityState,
  DisplayPresenceStatus,
  ManualPresenceStatus,
  UserPresenceStatus,
} from "../constants/presence.js";
import type {
  ConversationKind,
  ConversationMessageType,
  ConversationPriority,
  ConversationSource,
  ConversationStatus,
  WorkflowColorKey,
} from "../constants/conversations.js";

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
  createdAt: string;
}

export interface UsernameCheckResult {
  available: boolean;
  username: string;
  normalizedUsername: string;
  reason?: string;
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
  user: UserDTO;
  workspaceDisplayName: string | null;
  presenceStatus: DisplayPresenceStatus;
  isConnected: boolean;
  lastSeenAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface UserPresenceDTO {
  manualStatus: ManualPresenceStatus;
  effectiveStatus: DisplayPresenceStatus;
  activityState: ActivityState;
  isConnected: boolean;
  updatedAt: string | null;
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
  status: "pending" | "ready" | "failed" | "expired";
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
  unavailable: Record<
    string,
    { available: false; reason: string }
  >;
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
  role: WorkspaceRoleName;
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

export interface MessageDTO {
  id: string;
  channelId: string;
  parentId: string | null;
  content: string;
  author: MessageAuthorDTO;
  isEdited: boolean;
  mentions: MessageMentionDTO[];
  channelReferences: MessageChannelReferenceDTO[];
  linkPreviews?: LinkPreviewDTO[];
  deliveryState?: MessageDeliveryState;
  clientTempId?: string;
  createdAt: string;
  updatedAt: string;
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

export interface ApiErrorDTO {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}
