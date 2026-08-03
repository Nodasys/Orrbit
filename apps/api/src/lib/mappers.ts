import type {
  ChannelDTO,
  ConversationDTO,
  ConversationMessageDTO,
  ConversationSummaryDTO,
  ConversationUserDTO,
  FolderDTO,
  LabelDTO,
  MessageDTO,
  MessageReplyPreviewDTO,
  ReactionSummaryDTO,
  TeamDTO,
  ThreadSummaryDTO,
  UserDTO,
  WorkspaceDTO,
  WorkspaceRoleName,
} from "@orrbit/shared";
import { excerptMessageContent, redactSpoilers } from "@orrbit/shared";
import { toMediaAttachmentDTO } from "../modules/media/media-mapper.js";
import { decryptMessageContent } from "./message-crypto.js";

type UserRow = {
  id: string;
  email: string;
  displayName: string | null;
  username: string | null;
  avatarUrl: string | null;
  jobTitle: string | null;
  phone: string | null;
  company: string | null;
  location: string | null;
  emailVerified?: boolean;
  twoFactorEnabled?: boolean;
  usernameChangeAvailableAt?: Date | null;
  accountState?: UserDTO["accountState"];
  onboardingVersion?: number;
  onboardingCompletedAt?: Date | null;
  createdAt: Date;
};

export function toUserDTO(user: UserRow, opts?: { email?: string | null }): UserDTO {
  const email = opts?.email !== undefined ? (opts.email ?? "") : user.email;
  return {
    id: user.id,
    email,
    displayName: user.displayName ?? user.username ?? (email || "User"),
    username: user.username,
    avatarUrl: user.avatarUrl,
    jobTitle: user.jobTitle,
    phone: user.phone,
    company: user.company,
    location: user.location,
    emailVerified: user.emailVerified ?? false,
    twoFactorEnabled: user.twoFactorEnabled ?? false,
    usernameChangeAvailableAt: user.usernameChangeAvailableAt?.toISOString() ?? null,
    accountState: user.accountState ?? "active",
    onboardingVersion: user.onboardingVersion ?? 0,
    onboardingCompletedAt: user.onboardingCompletedAt?.toISOString() ?? null,
    createdAt: user.createdAt.toISOString(),
  };
}

type WorkspaceRow = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  iconUrl: string | null;
  visibility: "private" | "internal";
  conversationsEnabled?: boolean;
  foldersEnabled?: boolean;
  ownerId: string;
  lifecycleState?: "active" | "deletion_pending" | "deleting" | "deleted";
  deletionScheduledAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export function toWorkspaceDTO(
  workspace: WorkspaceRow,
  role: WorkspaceRoleName,
  effectivePermissions?: string[],
): WorkspaceDTO {
  return {
    id: workspace.id,
    name: workspace.name,
    slug: workspace.slug,
    description: workspace.description,
    iconUrl: workspace.iconUrl,
    visibility: workspace.visibility,
    conversationsEnabled: workspace.conversationsEnabled ?? true,
    foldersEnabled: workspace.foldersEnabled ?? true,
    ownerId: workspace.ownerId,
    lifecycleState: workspace.lifecycleState ?? "active",
    deletionScheduledAt: workspace.deletionScheduledAt?.toISOString() ?? null,
    role,
    effectivePermissions,
    createdAt: workspace.createdAt.toISOString(),
    updatedAt: workspace.updatedAt.toISOString(),
  };
}

type ChannelRow = {
  id: string;
  workspaceId: string;
  name: string;
  topic: string | null;
  type: "public" | "private";
  kind: "TEXT" | "VOICE" | "STAGE";
  categoryId: string | null;
  position: number;
  userLimit: number | null;
  voiceBitrate: number;
  voiceRegion: string | null;
  videoEnabled: boolean;
  screenShareEnabled: boolean;
  textChannelId: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export function toChannelDTO(channel: ChannelRow): ChannelDTO {
  return {
    id: channel.id,
    workspaceId: channel.workspaceId,
    name: channel.name,
    topic: channel.topic,
    type: channel.type,
    kind: channel.kind,
    categoryId: channel.categoryId,
    position: channel.position,
    userLimit: channel.userLimit,
    voiceBitrate: channel.voiceBitrate,
    voiceRegion: channel.voiceRegion,
    videoEnabled: channel.videoEnabled,
    screenShareEnabled: channel.screenShareEnabled,
    textChannelId: channel.textChannelId,
    createdAt: channel.createdAt.toISOString(),
    updatedAt: channel.updatedAt.toISOString(),
  };
}

type MessageRow = {
  id: string;
  version: number;
  clientMessageId?: string | null;
  channelId: string;
  parentId: string | null;
  replyToMessageId: string | null;
  threadReplyCount?: number;
  lastThreadReplyAt?: Date | null;
  type?: "text" | "gif" | "system";
  encryptedContent: string;
  contentIv: string;
  contentAuthTag: string;
  encryptionKeyVersion: number;
  editedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  author: {
    id: string;
    displayName: string | null;
    avatarUrl: string | null;
  };
  mentions?: Array<{
    mentionedUser: {
      id: string;
      displayName: string | null;
      username: string | null;
    };
  }>;
  channelReferences?: Array<{
    channel: {
      id: string;
      name: string;
      type: "public" | "private";
      deletedAt: Date | null;
    };
  }>;
  linkPreviews?: Array<{
    linkPreview: {
      id: string;
      url: string;
      domain: string | null;
      title: string | null;
      description: string | null;
      imageUrl: string | null;
      faviconUrl: string | null;
      status: "pending" | "ready" | "failed" | "unsupported";
    };
  }>;
  gifEmbed?: {
    provider: string;
    providerGifId: string | null;
    internalGifId?: string | null;
    title: string | null;
    originalUrl: string;
    previewUrl: string;
    width: number | null;
    height: number | null;
  } | null;
  mediaLinks?: Array<{
    sortOrder: number;
    caption: string | null;
    isSpoiler?: boolean;
    mediaAttachment: import("@prisma/client").MediaAttachment;
  }>;
  quotations?: Array<{
    quotedMessageId: string;
    sortOrder: number;
    snapshotExcerpt: string;
    snapshotAuthorId: string;
    snapshotAuthor?: { id: string; displayName: string | null; username: string | null } | null;
    quotedMessage?: { deletedAt: Date | null } | null;
  }>;
  forwardedFromMessageId?: string | null;
  forwardAttribution?: boolean;
  forwardedFrom?: {
    id: string;
    deletedAt: Date | null;
    author?: { id: string; displayName: string | null } | null;
  } | null;
  _count?: { revisions?: number };
  reactions?: Array<{
    emoji: string;
    emojiUnified: string;
    userId: string;
    user: { id: string; displayName: string | null; avatarUrl: string | null };
  }>;
  replyToMessage?: {
    id: string;
    type: "text" | "gif" | "system";
    deletedAt: Date | null;
    encryptedContent: string;
    contentIv: string;
    contentAuthTag: string;
    encryptionKeyVersion: number;
    author: { id: string; displayName: string | null; avatarUrl: string | null };
    gifEmbed?: { title: string | null } | null;
  } | null;
};

function buildReactionSummariesFromRows(
  rows: MessageRow["reactions"],
  currentUserId?: string,
): ReactionSummaryDTO[] {
  if (!rows?.length) return [];
  const grouped = new Map<string, ReactionSummaryDTO>();
  for (const row of rows) {
    const existing = grouped.get(row.emojiUnified);
    const user = {
      id: row.user.id,
      displayName: row.user.displayName ?? row.user.id,
      avatarUrl: row.user.avatarUrl,
    };
    if (existing) {
      existing.count += 1;
      if (row.userId === currentUserId) existing.reactedByCurrentUser = true;
      if ((existing.recentUsers?.length ?? 0) < 5) {
        existing.recentUsers = [...(existing.recentUsers ?? []), user];
      }
    } else {
      grouped.set(row.emojiUnified, {
        emoji: row.emoji,
        emojiUnified: row.emojiUnified,
        count: 1,
        reactedByCurrentUser: row.userId === currentUserId,
        recentUsers: [user],
      });
    }
  }
  return [...grouped.values()];
}

function buildReplyPreview(
  message: NonNullable<MessageRow["replyToMessage"]>,
): MessageReplyPreviewDTO {
  if (message.deletedAt) {
    return {
      id: message.id,
      author: {
        id: message.author.id,
        displayName: message.author.displayName ?? message.author.id,
        avatarUrl: message.author.avatarUrl,
      },
      type: message.type,
      content: null,
      deleted: true,
    };
  }
  const content =
    message.type === "gif"
      ? (message.gifEmbed?.title ?? "GIF")
      : excerptMessageContent(redactSpoilers(decryptMessageContent(message)));
  return {
    id: message.id,
    author: {
      id: message.author.id,
      displayName: message.author.displayName ?? message.author.id,
      avatarUrl: message.author.avatarUrl,
    },
    type: message.type,
    content,
    deleted: false,
  };
}

export function toMessageDTO(
  message: MessageRow,
  options?: {
    accessibleChannelIds?: Set<string>;
    memberDisplayNames?: Map<string, string>;
    currentUserId?: string;
    threadParticipants?: ThreadSummaryDTO["participants"];
    threadUnreadCount?: number;
  },
): MessageDTO {
  const accessibleChannelIds = options?.accessibleChannelIds;
  const thread: ThreadSummaryDTO | null =
    message.parentId === null && (message.threadReplyCount ?? 0) > 0
      ? {
          replyCount: message.threadReplyCount ?? 0,
          lastReplyAt: message.lastThreadReplyAt?.toISOString() ?? null,
          unreadCount: options?.threadUnreadCount ?? 0,
          participants: options?.threadParticipants ?? [],
        }
      : null;

  let forward: MessageDTO["forward"] = null;
  if (message.forwardedFromMessageId) {
    const unavailable = !message.forwardedFrom || Boolean(message.forwardedFrom.deletedAt);
    forward = {
      fromMessageId: unavailable ? null : message.forwardedFromMessageId,
      fromAuthorName: message.forwardAttribution
        ? (message.forwardedFrom?.author?.displayName ?? "Unknown")
        : null,
      withAttribution: Boolean(message.forwardAttribution),
    };
  }

  return {
    id: message.id,
    version: message.version,
    clientMessageId: message.clientMessageId ?? null,
    channelId: message.channelId,
    parentId: message.parentId,
    replyToMessageId: message.replyToMessageId,
    replyTo: message.replyToMessage ? buildReplyPreview(message.replyToMessage) : null,
    quotations: (message.quotations ?? []).map((q) => ({
      quotedMessageId: q.quotedMessageId,
      sortOrder: q.sortOrder,
      snapshotExcerpt: q.snapshotExcerpt,
      snapshotAuthorId: q.snapshotAuthorId,
      snapshotAuthorName: q.snapshotAuthor?.displayName ?? q.snapshotAuthor?.username ?? "Unknown",
      unavailable: Boolean(q.quotedMessage?.deletedAt),
    })),
    forward,
    type: message.type ?? "text",
    content: decryptMessageContent(message),
    author: {
      id: message.author.id,
      displayName: message.author.displayName ?? message.author.id,
      avatarUrl: message.author.avatarUrl,
    },
    isEdited: message.editedAt !== null,
    revisionCount: message._count?.revisions ?? 0,
    mentions:
      message.mentions?.map((mention) => ({
        userId: mention.mentionedUser.id,
        displayName:
          options?.memberDisplayNames?.get(mention.mentionedUser.id) ??
          mention.mentionedUser.displayName ??
          mention.mentionedUser.username ??
          mention.mentionedUser.id,
      })) ?? [],
    channelReferences:
      message.channelReferences?.map((reference) => ({
        channelId: reference.channel.id,
        name: reference.channel.name,
        accessible:
          reference.channel.deletedAt === null &&
          (reference.channel.type === "public" ||
            accessibleChannelIds?.has(reference.channel.id) === true),
      })) ?? [],
    linkPreviews:
      message.linkPreviews
        ?.filter((entry) => entry.linkPreview.status === "ready")
        .map((entry) => ({
          id: entry.linkPreview.id,
          url: entry.linkPreview.url,
          domain: entry.linkPreview.domain,
          title: entry.linkPreview.title,
          description: entry.linkPreview.description,
          imageUrl: entry.linkPreview.imageUrl,
          faviconUrl: entry.linkPreview.faviconUrl,
          status: entry.linkPreview.status,
        })) ?? [],
    gifEmbed: message.gifEmbed
      ? {
          provider: message.gifEmbed.provider,
          providerGifId: message.gifEmbed.providerGifId,
          internalGifId: message.gifEmbed.internalGifId ?? null,
          title: message.gifEmbed.title,
          originalUrl: message.gifEmbed.originalUrl,
          previewUrl: message.gifEmbed.previewUrl,
          width: message.gifEmbed.width,
          height: message.gifEmbed.height,
        }
      : null,
    reactions: buildReactionSummariesFromRows(message.reactions, options?.currentUserId),
    attachments: (message.mediaLinks ?? []).map((link) =>
      toMediaAttachmentDTO({
        ...link.mediaAttachment,
        sortOrder: link.sortOrder,
        caption: link.caption,
        isSpoiler: link.isSpoiler ?? false,
      }),
    ),
    thread,
    createdAt: message.createdAt.toISOString(),
    updatedAt: message.updatedAt.toISOString(),
  };
}

type ConversationUserRow = {
  id: string;
  email: string;
  displayName: string | null;
  avatarUrl: string | null;
  jobTitle: string | null;
  phone: string | null;
  company: string | null;
  location: string | null;
};

export function toConversationUserDTO(
  user: ConversationUserRow,
  opts?: { email?: string | null },
): ConversationUserDTO {
  const email = opts?.email !== undefined ? (opts.email ?? "") : user.email;
  return {
    ...user,
    email,
    displayName: user.displayName ?? (email || "User"),
  };
}

type LabelRow = {
  id: string;
  workspaceId: string;
  name: string;
  colorKey: string;
  createdAt: Date;
  updatedAt: Date;
};

export function toLabelDTO(label: LabelRow): LabelDTO {
  return {
    ...label,
    colorKey: label.colorKey as LabelDTO["colorKey"],
    createdAt: label.createdAt.toISOString(),
    updatedAt: label.updatedAt.toISOString(),
  };
}

type TeamRow = {
  id: string;
  workspaceId: string;
  name: string;
  description: string | null;
  colorKey: string;
  createdAt: Date;
  updatedAt: Date;
  members: Array<{ user: ConversationUserRow }>;
};

export function toTeamDTO(team: TeamRow): TeamDTO {
  return {
    id: team.id,
    workspaceId: team.workspaceId,
    name: team.name,
    description: team.description,
    colorKey: team.colorKey as TeamDTO["colorKey"],
    members: team.members.map(({ user }) => toConversationUserDTO(user)),
    createdAt: team.createdAt.toISOString(),
    updatedAt: team.updatedAt.toISOString(),
  };
}

type FolderRow = {
  id: string;
  workspaceId: string;
  name: string;
  sortOrder: number;
  createdAt: Date;
  updatedAt: Date;
};

export function toFolderDTO(folder: FolderRow): FolderDTO {
  return {
    ...folder,
    createdAt: folder.createdAt.toISOString(),
    updatedAt: folder.updatedAt.toISOString(),
  };
}

type ConversationMessageRow = {
  id: string;
  conversationId: string;
  type: ConversationMessageDTO["type"];
  encryptedContent: string;
  contentIv: string;
  contentAuthTag: string;
  encryptionKeyVersion: number;
  editedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  author: ConversationUserRow;
  mentions: Array<{
    id: string;
    conversationId: string;
    messageId: string;
    userId: string;
    createdAt: Date;
  }>;
};

export function toConversationMessageDTO(message: ConversationMessageRow): ConversationMessageDTO {
  return {
    id: message.id,
    conversationId: message.conversationId,
    type: message.type,
    content: decryptMessageContent(message),
    author: toConversationUserDTO(message.author),
    mentions: message.mentions.map((mention) => ({
      ...mention,
      createdAt: mention.createdAt.toISOString(),
    })),
    isEdited: message.editedAt !== null,
    createdAt: message.createdAt.toISOString(),
    updatedAt: message.updatedAt.toISOString(),
  };
}

type ConversationRow = {
  id: string;
  workspaceId: string;
  title: string;
  description: string | null;
  kind: ConversationSummaryDTO["kind"];
  source: ConversationSummaryDTO["source"];
  status: ConversationSummaryDTO["status"];
  priority: ConversationSummaryDTO["priority"];
  createdBy: ConversationUserRow;
  assignedUser: ConversationUserRow | null;
  assignedTeam: TeamRow | null;
  folder: FolderRow | null;
  channel: ChannelRow | null;
  labels: Array<{ label: LabelRow }>;
  participants: Array<{
    user: ConversationUserRow;
    unreadCount: number;
    lastReadAt: Date | null;
    createdAt: Date;
  }>;
  messages: ConversationMessageRow[];
  _count: { participants: number; messages: number };
  lastActivityAt: Date;
  dueAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export function toConversationSummaryDTO(
  conversation: ConversationRow,
  viewerId: string,
  emailVisibility?: Map<string, string>,
): ConversationSummaryDTO {
  const viewer = conversation.participants.find((p) => p.user.id === viewerId);
  const emailFor = (user: ConversationUserRow) => {
    if (!emailVisibility) return undefined;
    return { email: emailVisibility.get(user.id) ?? "" };
  };
  return {
    id: conversation.id,
    workspaceId: conversation.workspaceId,
    title: conversation.title,
    description: conversation.description,
    kind: conversation.kind,
    source: conversation.source,
    status: conversation.status,
    priority: conversation.priority,
    createdBy: toConversationUserDTO(conversation.createdBy, emailFor(conversation.createdBy)),
    assignment: {
      user: conversation.assignedUser
        ? toConversationUserDTO(conversation.assignedUser, emailFor(conversation.assignedUser))
        : null,
      team: conversation.assignedTeam ? toTeamDTO(conversation.assignedTeam) : null,
    },
    folder: conversation.folder ? toFolderDTO(conversation.folder) : null,
    channel: conversation.channel ? toChannelDTO(conversation.channel) : null,
    labels: conversation.labels.map(({ label }) => toLabelDTO(label)),
    participantCount: conversation._count.participants,
    unreadCount: viewer?.unreadCount ?? 0,
    privateNoteCount: conversation._count.messages,
    lastMessage: conversation.messages[0]
      ? toConversationMessageDTO(conversation.messages[0])
      : null,
    lastActivityAt: conversation.lastActivityAt.toISOString(),
    dueAt: conversation.dueAt?.toISOString() ?? null,
    createdAt: conversation.createdAt.toISOString(),
    updatedAt: conversation.updatedAt.toISOString(),
  };
}

export function toConversationDTO(
  conversation: ConversationRow,
  viewerId: string,
): ConversationDTO {
  return {
    ...toConversationSummaryDTO(conversation, viewerId),
    participants: conversation.participants.map((participant) => ({
      user: toConversationUserDTO(participant.user),
      unreadCount: participant.unreadCount,
      lastReadAt: participant.lastReadAt?.toISOString() ?? null,
      createdAt: participant.createdAt.toISOString(),
    })),
  };
}
