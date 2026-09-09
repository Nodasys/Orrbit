import type {
  DmConversationListItemDTO,
  DmForwardMetaDTO,
  DmMessageDTO,
  DmQuotationDTO,
  DmReactionDTO,
  DmReplyPreviewDTO,
  DmThreadSummaryDTO,
  DmUserSummaryDTO,
} from "@orrbit/shared";
import { excerptForSnapshot, redactSpoilers } from "@orrbit/shared";
import type { MediaAttachment } from "@prisma/client";
import { decryptMessageContent } from "../../lib/message-crypto.js";
import { prisma } from "../../lib/prisma.js";
import { toMediaAttachmentDTO } from "../media/media-mapper.js";

type UserRow = {
  id: string;
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
  customStatus: string | null;
  presenceStatus: string | null;
};

import * as redisPresence from "../../websocket/presence.js";

export function toDmUserSummary(
  user: UserRow,
  nickname: string | null = null,
  showPresence = false,
  effectivePresence: string | null = null,
): DmUserSummaryDTO {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl,
    customStatus: showPresence ? user.customStatus : null,
    presenceStatus: showPresence ? (effectivePresence ?? user.presenceStatus ?? "offline") : null,
    nickname,
  };
}

export async function toDmUserSummaryAsync(
  user: UserRow,
  nickname: string | null = null,
  showPresence = false,
): Promise<DmUserSummaryDTO> {
  const displayStatus = showPresence ? await redisPresence.getDisplayStatus(user.id) : null;
  return toDmUserSummary(user, nickname, showPresence, displayStatus);
}

export async function loadNicknames(
  ownerId: string,
  targetIds: string[],
): Promise<Map<string, string>> {
  if (targetIds.length === 0) return new Map();
  const rows = await prisma.userNickname.findMany({
    where: { ownerId, targetId: { in: targetIds } },
    select: { targetId: true, nickname: true },
  });
  return new Map(rows.map((r) => [r.targetId, r.nickname]));
}

function excerpt(content: string, max = 120): string {
  const trimmed = redactSpoilers(content).replace(/\s+/g, " ").trim();
  return trimmed.length <= max ? trimmed : `${trimmed.slice(0, max)}…`;
}

export function mapDmReactions(
  reactions: Array<{ emoji: string; emojiUnified: string; userId: string }>,
  viewerId: string,
): DmReactionDTO[] {
  const byEmoji = new Map<string, DmReactionDTO>();
  for (const reaction of reactions) {
    const existing = byEmoji.get(reaction.emojiUnified);
    if (existing) {
      existing.count += 1;
      existing.userIds.push(reaction.userId);
      if (reaction.userId === viewerId) existing.reactedByMe = true;
    } else {
      byEmoji.set(reaction.emojiUnified, {
        emoji: reaction.emoji,
        emojiUnified: reaction.emojiUnified,
        count: 1,
        reactedByMe: reaction.userId === viewerId,
        userIds: [reaction.userId],
      });
    }
  }
  return [...byEmoji.values()];
}

export type DmMessageRow = {
  id: string;
  conversationId: string;
  senderId: string;
  type: "text" | "system";
  systemKind: string | null;
  encryptedContent: string;
  contentIv: string;
  contentAuthTag: string;
  encryptionKeyVersion: number;
  replyToMessageId: string | null;
  parentId?: string | null;
  threadReplyCount?: number;
  lastThreadReplyAt?: Date | null;
  forwardedFromMessageId?: string | null;
  forwardAttribution?: boolean;
  editedAt: Date | null;
  deletedAt: Date | null;
  deletedForEveryone: boolean;
  clientMessageId: string | null;
  sequence: bigint;
  version?: number;
  createdAt: Date;
  sender?: UserRow | null;
  replyToMessage?: {
    id: string;
    senderId: string;
    deletedAt: Date | null;
    deletedForEveryone: boolean;
    encryptedContent: string;
    contentIv: string;
    contentAuthTag: string;
    encryptionKeyVersion: number;
    sender?: UserRow | null;
  } | null;
  reactions?: Array<{ emoji: string; emojiUnified: string; userId: string }>;
  mediaLinks?: Array<{
    sortOrder: number;
    caption: string | null;
    isSpoiler?: boolean;
    mediaAttachment: MediaAttachment;
  }>;
  quotations?: Array<{
    quotedMessageId: string;
    sortOrder: number;
    snapshotExcerpt: string;
    snapshotAuthorId: string;
    snapshotAuthor?: UserRow | null;
    quotedMessage?: { deletedAt: Date | null; deletedForEveryone: boolean } | null;
  }>;
  forwardedFrom?: {
    id: string;
    senderId: string;
    deletedAt: Date | null;
    deletedForEveryone: boolean;
    sender?: UserRow | null;
  } | null;
  _count?: { revisions?: number };
  threadFollowers?: Array<{ userId: string }>;
};

export async function toDmMessageDTO(
  row: DmMessageRow,
  viewerId: string,
  options?: {
    hiddenForMe?: boolean;
    nickname?: string | null;
    pinnedByMe?: boolean;
    savedByMe?: boolean;
    followedByMe?: boolean;
  },
): Promise<DmMessageDTO> {
  const deleted = Boolean(row.deletedAt) || row.deletedForEveryone;
  const content = deleted ? "" : decryptMessageContent(row);

  let replyTo: DmReplyPreviewDTO | null = null;
  if (row.replyToMessageId) {
    if (
      !row.replyToMessage ||
      row.replyToMessage.deletedAt ||
      row.replyToMessage.deletedForEveryone
    ) {
      replyTo = {
        id: row.replyToMessageId,
        senderId: row.replyToMessage?.senderId ?? "",
        senderName: "Unknown",
        content: null,
        unavailable: true,
      };
    } else {
      const replyContent = decryptMessageContent(row.replyToMessage);
      replyTo = {
        id: row.replyToMessage.id,
        senderId: row.replyToMessage.senderId,
        senderName:
          row.replyToMessage.sender?.displayName ??
          row.replyToMessage.sender?.username ??
          "Unknown",
        content: excerpt(replyContent, 80),
        unavailable: false,
      };
    }
  }

  const attachments = (row.mediaLinks ?? []).map((link) =>
    toMediaAttachmentDTO({
      ...link.mediaAttachment,
      sortOrder: link.sortOrder,
      caption: link.caption,
      isSpoiler: link.isSpoiler ?? false,
    }),
  );

  const quotations: DmQuotationDTO[] = (row.quotations ?? []).map((q) => ({
    quotedMessageId: q.quotedMessageId,
    sortOrder: q.sortOrder,
    snapshotExcerpt: q.snapshotExcerpt,
    snapshotAuthorId: q.snapshotAuthorId,
    snapshotAuthorName: q.snapshotAuthor?.displayName ?? q.snapshotAuthor?.username ?? "Unknown",
    unavailable: Boolean(q.quotedMessage?.deletedAt || q.quotedMessage?.deletedForEveryone),
  }));

  let thread: DmThreadSummaryDTO | null = null;
  if (!row.parentId && (row.threadReplyCount ?? 0) > 0) {
    const followedByMe =
      options?.followedByMe ?? Boolean(row.threadFollowers?.some((f) => f.userId === viewerId));
    thread = {
      replyCount: row.threadReplyCount ?? 0,
      lastReplyAt: row.lastThreadReplyAt?.toISOString() ?? null,
      followedByMe,
    };
  } else if (!row.parentId && row.threadReplyCount === 0) {
    thread = {
      replyCount: 0,
      lastReplyAt: null,
      followedByMe:
        options?.followedByMe ?? Boolean(row.threadFollowers?.some((f) => f.userId === viewerId)),
    };
  }

  let forward: DmForwardMetaDTO | null = null;
  if (row.forwardedFromMessageId) {
    const fromSender = row.forwardedFrom?.sender;
    const unavailable =
      !row.forwardedFrom || row.forwardedFrom.deletedAt || row.forwardedFrom.deletedForEveryone;
    forward = {
      fromMessageId: unavailable ? null : row.forwardedFromMessageId,
      fromSenderName: row.forwardAttribution
        ? (fromSender?.displayName ?? fromSender?.username ?? "Unknown")
        : null,
      withAttribution: Boolean(row.forwardAttribution),
    };
  }

  let temporary: DmMessageDTO["temporary"] = null;
  try {
    const { getTemporaryPolicyForMessage } = await import("../composer/temporary.service.js");
    temporary = await getTemporaryPolicyForMessage({
      viewerId,
      dmMessageId: row.id,
    });
  } catch {
    temporary = null;
  }

  return {
    id: row.id,
    conversationId: row.conversationId,
    senderId: row.senderId,
    sender: row.sender ? toDmUserSummary(row.sender, options?.nickname ?? null) : null,
    type: row.type,
    systemKind: row.systemKind as DmMessageDTO["systemKind"],
    content: content.trim() === "" && attachments.length > 0 ? "" : content,
    replyTo,
    parentId: row.parentId ?? null,
    quotations,
    thread: row.parentId ? null : thread,
    forward,
    reactions: mapDmReactions(row.reactions ?? [], viewerId),
    attachments: deleted ? [] : attachments,
    temporary,
    editedAt: row.editedAt?.toISOString() ?? null,
    revisionCount: row._count?.revisions ?? 0,
    version: row.version ?? 1,
    deletedAt: row.deletedAt?.toISOString() ?? null,
    deletedForEveryone: row.deletedForEveryone,
    hiddenForMe: Boolean(options?.hiddenForMe),
    pinnedByMe: options?.pinnedByMe,
    savedByMe: options?.savedByMe,
    clientMessageId: row.clientMessageId,
    sequence: row.sequence.toString(),
    createdAt: row.createdAt.toISOString(),
    deliveryState: "sent",
  };
}

export function previewFromEncrypted(row: {
  deletedAt: Date | null;
  deletedForEveryone: boolean;
  encryptedContent: string;
  contentIv: string;
  contentAuthTag: string;
  encryptionKeyVersion: number;
  type: string;
}): string {
  if (row.deletedAt || row.deletedForEveryone) return "Message deleted";
  if (row.type === "system") return "System update";
  try {
    return excerpt(decryptMessageContent(row));
  } catch {
    return "";
  }
}

export function snapshotExcerptFromContent(content: string, max = 280): string {
  return excerptForSnapshot(content, max);
}

export function toConversationListItem(input: {
  id: string;
  type: "DIRECT" | "GROUP";
  securityMode: DmConversationListItemDTO["securityMode"];
  name: string | null;
  iconUrl: string | null;
  peer: DmUserSummaryDTO | null;
  memberPreviews?: DmUserSummaryDTO[];
  memberCount: number;
  lastMessage: DmConversationListItemDTO["lastMessage"];
  draftPreview: string | null;
  unreadCount: number;
  importantUnreadCount: number;
  mutedUntil: Date | null;
  pinnedAt: Date | null;
  archivedAt: Date | null;
  notificationMode: DmConversationListItemDTO["notificationMode"];
  isRequest: boolean;
  requestStatus: DmConversationListItemDTO["requestStatus"];
  lastMessageAt: Date | null;
  updatedAt: Date;
}): DmConversationListItemDTO {
  return {
    id: input.id,
    type: input.type,
    securityMode: input.securityMode,
    name: input.name,
    iconUrl: input.iconUrl,
    peer: input.peer,
    memberPreviews: input.memberPreviews ?? [],
    memberCount: input.memberCount,
    lastMessage: input.lastMessage,
    draftPreview: input.draftPreview,
    unreadCount: input.unreadCount,
    importantUnreadCount: input.importantUnreadCount,
    mutedUntil: input.mutedUntil?.toISOString() ?? null,
    pinnedAt: input.pinnedAt?.toISOString() ?? null,
    archivedAt: input.archivedAt?.toISOString() ?? null,
    notificationMode: input.notificationMode,
    isRequest: input.isRequest,
    requestStatus: input.requestStatus,
    lastMessageAt: input.lastMessageAt?.toISOString() ?? null,
    updatedAt: input.updatedAt.toISOString(),
  };
}
