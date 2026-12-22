export interface PrivacyPreferences {
  allowDirectMessages: boolean;
  allowFriendRequests: boolean;
  showOnlineStatus: boolean;
  readReceipts: boolean;
  typingIndicators: boolean;
  /** Who may message-request this user. */
  whoCanFindByUsername: "everyone" | "shared_workspace" | "contacts" | "nobody";
  whoCanFindByDisplayName: "everyone" | "shared_workspace" | "contacts" | "nobody";
  whoCanSendContactRequest: "everyone" | "shared_workspace" | "contacts" | "nobody";
  whoCanMessageRequest: "everyone" | "shared_workspace" | "contacts" | "nobody";
  whoCanSeeOnlineStatus: "everyone" | "shared_workspace" | "contacts" | "nobody";
  whoCanSeeLastActive: "everyone" | "shared_workspace" | "contacts" | "nobody";
  /** Who may see this user's email address in profiles and member lists. */
  whoCanSeeEmail: "everyone" | "shared_workspace" | "contacts" | "nobody";
  /** Who may see when this user joined a workspace. */
  whoCanSeeJoinedAt: "everyone" | "shared_workspace" | "contacts" | "nobody";
  whoCanSeeBiography: "everyone" | "shared_workspace" | "contacts" | "nobody";
  whoCanSeeLinks: "everyone" | "shared_workspace" | "contacts" | "nobody";
  whoCanSeeConnections: "everyone" | "shared_workspace" | "contacts" | "nobody";
  whoCanSeeListening: "everyone" | "shared_workspace" | "contacts" | "nobody";
  sendReadReceipts: boolean;
  sendTypingIndicators: boolean;
  showSharedWorkspaces: boolean;
  allowContactRequests: boolean;
  searchVisibility: "everyone" | "workspace" | "nobody";
  /** On top of being allowed to message this user; contacts may add them unless "nobody". */
  whoCanAddToGroups: "everyone" | "shared_workspace" | "contacts" | "nobody";
  blockedUsers: string[];
  mutedUsers: string[];
}

export interface TextMediaPreferences {
  messagePreview: boolean;
  markdownRendering: boolean;
  linkPreviews: boolean;
  embeddedMedia: boolean;
  gifAutoplay: boolean;
  imageCompression: boolean;
  uploadQuality: "original" | "balanced" | "compact";
  emojiDisplay: "native" | "system";
  animatedEmoji: boolean;
  stickerSuggestions: boolean;
  spellcheck: boolean;
  messageGrouping: boolean;
  showEditedLabels: boolean;
  confirmBeforeDelete: boolean;
}

export interface StoragePreferences {
  autoDownloadImages: boolean;
  autoDownloadFiles: boolean;
  dataSaver: boolean;
  maxCacheMb: number;
}

export interface SecurityPreferences {
  securityAlerts: boolean;
}

export interface UserPreferenceDocument {
  privacy: PrivacyPreferences;
  textMedia: TextMediaPreferences;
  storage: StoragePreferences;
  security: SecurityPreferences;
}

export const defaultPreferenceDocument: UserPreferenceDocument = {
  privacy: {
    allowDirectMessages: true,
    allowFriendRequests: true,
    showOnlineStatus: true,
    readReceipts: true,
    typingIndicators: true,
    whoCanFindByUsername: "everyone",
    whoCanFindByDisplayName: "shared_workspace",
    whoCanSendContactRequest: "everyone",
    whoCanMessageRequest: "shared_workspace",
    whoCanSeeOnlineStatus: "shared_workspace",
    whoCanSeeLastActive: "contacts",
    whoCanSeeEmail: "nobody",
    whoCanSeeJoinedAt: "shared_workspace",
    whoCanSeeBiography: "shared_workspace",
    whoCanSeeLinks: "shared_workspace",
    whoCanSeeConnections: "shared_workspace",
    whoCanSeeListening: "shared_workspace",
    sendReadReceipts: true,
    sendTypingIndicators: true,
    showSharedWorkspaces: true,
    allowContactRequests: true,
    searchVisibility: "workspace",
    whoCanAddToGroups: "everyone",
    blockedUsers: [],
    mutedUsers: [],
  },
  textMedia: {
    messagePreview: true,
    markdownRendering: true,
    linkPreviews: true,
    embeddedMedia: true,
    gifAutoplay: false,
    imageCompression: true,
    uploadQuality: "balanced",
    emojiDisplay: "native",
    animatedEmoji: true,
    stickerSuggestions: true,
    spellcheck: true,
    messageGrouping: true,
    showEditedLabels: true,
    confirmBeforeDelete: true,
  },
  storage: {
    autoDownloadImages: false,
    autoDownloadFiles: false,
    dataSaver: false,
    maxCacheMb: 512,
  },
  security: {
    securityAlerts: true,
  },
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function mergeSection<T>(defaults: T, value: unknown): T {
  if (!isRecord(value)) return { ...defaults };
  return { ...defaults, ...value } as T;
}

function normalizePrivacy(privacy: PrivacyPreferences): PrivacyPreferences {
  // Older versions saved "workspace" here as a default nobody could change.
  const groups = privacy.whoCanAddToGroups as string;
  return groups === "workspace" ? { ...privacy, whoCanAddToGroups: "everyone" } : privacy;
}

export function normalizePreferenceDocument(
  value: Record<string, unknown> | null | undefined,
): UserPreferenceDocument {
  return {
    privacy: normalizePrivacy(mergeSection(defaultPreferenceDocument.privacy, value?.privacy)),
    textMedia: mergeSection(defaultPreferenceDocument.textMedia, value?.textMedia),
    storage: mergeSection(defaultPreferenceDocument.storage, value?.storage),
    security: mergeSection(defaultPreferenceDocument.security, value?.security),
  };
}

export function patchPreferenceDocument(
  current: Record<string, unknown>,
  patch: Partial<UserPreferenceDocument>,
): Record<string, unknown> {
  const normalized = normalizePreferenceDocument(current);
  return {
    ...normalized,
    ...patch,
    privacy: { ...normalized.privacy, ...patch.privacy },
    textMedia: { ...normalized.textMedia, ...patch.textMedia },
    storage: { ...normalized.storage, ...patch.storage },
    security: { ...normalized.security, ...patch.security },
  };
}
