import type {
  DmConversationListItemDTO,
  DmMessageDTO,
  DmReactionDTO,
  DmReplyPreviewDTO,
  DmUserSummaryDTO,
} from "@orrbit/shared";
import { decryptMessageContent } from "../../lib/message-crypto.js";
import { prisma } from "../../lib/prisma.js";
import { toMediaAttachmentDTO } from "../media/media-mapper.js";
import type { MediaAttachment } from "@prisma/client";

type UserRow = {
  id: string;
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
  customStatus: string | null;
  presenceStatus: string | null;
};

export function toDmUserSummary(
  user: UserRow,
  nickname: string | null = null,
): DmUserSummaryDTO {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl,
    customStatus: user.customStatus,
    presenceStatus: user.presenceStatus,
    nickname,
  };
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
  const trimmed = content.replace(/\s+/g, " ").trim();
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

export async function toDmMessageDTO(
  row: {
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
    editedAt: Date | null;
    deletedAt: Date | null;
    deletedForEveryone: boolean;
    clientMessageId: string | null;
    sequence: bigint;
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
      mediaAttachment: MediaAttachment;
    }>;
  },
  viewerId: string,
  options?: { hiddenForMe?: boolean; nickname?: string | null },
): Promise<DmMessageDTO> {
  const deleted = Boolean(row.deletedAt) || row.deletedForEveryone;
  const content = deleted
    ? ""
    : decryptMessageContent(row);

  let replyTo: DmReplyPreviewDTO | null = null;
  if (row.replyToMessageId) {
    if (!row.replyToMessage || row.replyToMessage.deletedAt || row.replyToMessage.deletedForEveryone) {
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
    }),
  );

  return {
    id: row.id,
    conversationId: row.conversationId,
    senderId: row.senderId,
    sender: row.sender
      ? toDmUserSummary(row.sender, options?.nickname ?? null)
      : null,
    type: row.type,
    systemKind: row.systemKind as DmMessageDTO["systemKind"],
    content: content.trim() === "" && attachments.length > 0 ? "" : content,
    replyTo,
    reactions: mapDmReactions(row.reactions ?? [], viewerId),
    attachments: deleted ? [] : attachments,
    editedAt: row.editedAt?.toISOString() ?? null,
    deletedAt: row.deletedAt?.toISOString() ?? null,
    deletedForEveryone: row.deletedForEveryone,
    hiddenForMe: Boolean(options?.hiddenForMe),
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

export function toConversationListItem(input: {
  id: string;
  type: "DIRECT" | "GROUP";
  name: string | null;
  iconUrl: string | null;
  peer: DmUserSummaryDTO | null;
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
    name: input.name,
    iconUrl: input.iconUrl,
    peer: input.peer,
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
