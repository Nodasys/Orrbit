import type { MessageDTO } from "@orrbit/shared";
import { prisma } from "../../lib/prisma.js";
import {
  requireChannelPermission,
  requireWorkspaceMembership,
} from "../../lib/permissions.js";
import { WORKSPACE_PERMISSIONS } from "@orrbit/shared";

const mentionMessageSelect = {
  id: true,
  version: true,
  clientMessageId: true,
  channelId: true,
  parentId: true,
  replyToMessageId: true,
  threadReplyCount: true,
  lastThreadReplyAt: true,
  type: true,
  encryptedContent: true,
  contentIv: true,
  contentAuthTag: true,
  encryptionKeyVersion: true,
  editedAt: true,
  createdAt: true,
  updatedAt: true,
  author: {
    select: { id: true, displayName: true, avatarUrl: true },
  },
  mentions: {
    select: {
      mentionedUser: {
        select: { id: true, displayName: true, username: true },
      },
    },
  },
  channelReferences: {
    select: {
      channel: {
        select: { id: true, name: true, type: true, deletedAt: true },
      },
    },
  },
  linkPreviews: {
    orderBy: { sortOrder: "asc" },
    select: {
      linkPreview: {
        select: {
          id: true,
          url: true,
          domain: true,
          title: true,
          description: true,
          imageUrl: true,
          faviconUrl: true,
          status: true,
        },
      },
    },
  },
  gifEmbed: {
    select: {
      provider: true,
      providerGifId: true,
      internalGifId: true,
      title: true,
      originalUrl: true,
      previewUrl: true,
      width: true,
      height: true,
    },
  },
  mediaLinks: {
    orderBy: { sortOrder: "asc" },
    include: { mediaAttachment: true },
  },
  quotations: {
    orderBy: { sortOrder: "asc" },
    include: {
      snapshotAuthor: { select: { id: true, displayName: true, username: true } },
      quotedMessage: { select: { deletedAt: true } },
    },
  },
  forwardedFrom: {
    select: {
      id: true,
      deletedAt: true,
      author: { select: { id: true, displayName: true } },
    },
  },
  forwardAttribution: true,
  forwardedFromMessageId: true,
  _count: { select: { revisions: true } },
  reactions: {
    select: {
      emoji: true,
      emojiUnified: true,
      userId: true,
      user: { select: { id: true, displayName: true, avatarUrl: true } },
    },
  },
  replyToMessage: {
    select: {
      id: true,
      type: true,
      deletedAt: true,
      encryptedContent: true,
      contentIv: true,
      contentAuthTag: true,
      encryptionKeyVersion: true,
      author: { select: { id: true, displayName: true, avatarUrl: true } },
      gifEmbed: { select: { title: true } },
    },
  },
} as const;

export async function listMentionsForUser(
  userId: string,
  workspaceId: string,
  limit = 50,
): Promise<MessageDTO[]> {
  await requireWorkspaceMembership(userId, workspaceId);

  const accessibleChannelIds = await getAccessibleChannelIds(userId, workspaceId);
  const memberDisplayNames = await getMemberDisplayNames(workspaceId);

  const rows = await prisma.messageMention.findMany({
    where: {
      mentionedUserId: userId,
      workspaceId,
      message: { deletedAt: null },
    },
    orderBy: { createdAt: "desc" },
    take: limit,
    select: {
      message: { select: mentionMessageSelect },
    },
  });

  const { toMessageDTO } = await import("../../lib/mappers.js");
  return rows.map((row) =>
    toMessageDTO(row.message, {
      accessibleChannelIds,
      memberDisplayNames,
    }),
  );
}

async function getAccessibleChannelIds(
  userId: string,
  workspaceId: string,
): Promise<Set<string>> {
  const membership = await requireWorkspaceMembership(userId, workspaceId);
  const isAdmin = membership.role === "admin" || membership.role === "owner";

  const channels = await prisma.channel.findMany({
    where: { workspaceId, deletedAt: null },
    select: {
      id: true,
      type: true,
      members: { where: { userId }, select: { id: true } },
    },
  });

  const accessible = new Set<string>();
  await Promise.all(
    channels.map(async (channel) => {
      if (!(channel.type === "public" || isAdmin || channel.members.length > 0)) return;
      try {
        await requireChannelPermission(
          userId,
          channel.id,
          WORKSPACE_PERMISSIONS.READ_MESSAGE_HISTORY,
        );
        accessible.add(channel.id);
      } catch {
        // Access filtering intentionally treats any resolution failure as denial.
      }
    }),
  );
  return accessible;
}

async function getMemberDisplayNames(
  workspaceId: string,
): Promise<Map<string, string>> {
  const members = await prisma.workspaceMember.findMany({
    where: { workspaceId },
    select: {
      workspaceDisplayName: true,
      user: { select: { id: true, displayName: true, username: true } },
    },
  });
  const map = new Map<string, string>();
  for (const member of members) {
    map.set(
      member.user.id,
      member.workspaceDisplayName ??
        member.user.displayName ??
        member.user.username ??
        member.user.id,
    );
  }
  return map;
}

export { getAccessibleChannelIds, getMemberDisplayNames, mentionMessageSelect };
