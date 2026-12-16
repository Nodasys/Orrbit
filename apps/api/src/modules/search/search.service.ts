import type {
  WorkspaceSearchHitDTO,
  WorkspaceSearchQuery,
  WorkspaceSearchResultDTO,
} from "@orrbit/shared";
import { decryptMessageContent } from "../../lib/message-crypto.js";
import { requireWorkspaceMembership } from "../../lib/permissions.js";
import { prisma } from "../../lib/prisma.js";
import { getAccessibleChannelIds, getMemberDisplayNames } from "../messages/mention.service.js";
import { excerpt, foldForSearch } from "./search-text.js";

/**
 * Channel messages are encrypted at rest, so the database cannot match their text: recent
 * history is decrypted in batches and matched here, up to a bounded number of messages.
 */
const MESSAGE_SCAN_BATCH = 400;
const MESSAGE_SCAN_MAX = 4000;

export async function searchWorkspace(
  userId: string,
  workspaceId: string,
  query: WorkspaceSearchQuery,
): Promise<WorkspaceSearchResultDTO> {
  await requireWorkspaceMembership(userId, workspaceId);
  const accessibleChannelIds = await getAccessibleChannelIds(userId, workspaceId);
  const memberDisplayNames = await getMemberDisplayNames(workspaceId);
  const q = query.q.trim();
  const type = query.type ?? "all";
  const limit = query.limit;
  const hits: WorkspaceSearchHitDTO[] = [];

  const pushHits = (items: WorkspaceSearchHitDTO[]) => {
    for (const item of items) {
      if (hits.length >= limit) break;
      hits.push(item);
    }
  };

  if (type === "all" || type === "channels") {
    const channels = await prisma.channel.findMany({
      where: {
        workspaceId,
        deletedAt: null,
        OR: [
          { name: { contains: q, mode: "insensitive" } },
          { topic: { contains: q, mode: "insensitive" } },
        ],
        ...(accessibleChannelIds ? { id: { in: [...accessibleChannelIds] } } : {}),
      },
      take: limit,
      orderBy: { name: "asc" },
      select: { id: true, name: true, topic: true, type: true },
    });
    pushHits(
      channels.map((channel) => ({
        id: channel.id,
        type: "channel",
        title: `#${channel.name}`,
        subtitle: channel.topic,
        excerpt: channel.type,
        channelId: channel.id,
        channelName: channel.name,
        conversationId: null,
        messageId: null,
        url: null,
        authorName: null,
        createdAt: null,
      })),
    );
  }

  if (hits.length < limit && (type === "all" || type === "members")) {
    const members = await prisma.workspaceMember.findMany({
      where: {
        workspaceId,
        OR: [
          { workspaceDisplayName: { contains: q, mode: "insensitive" } },
          { user: { displayName: { contains: q, mode: "insensitive" } } },
          { user: { username: { contains: q, mode: "insensitive" } } },
          { user: { email: { contains: q, mode: "insensitive" } } },
        ],
      },
      take: limit - hits.length,
      select: {
        id: true,
        workspaceDisplayName: true,
        user: { select: { id: true, displayName: true, username: true, email: true } },
      },
    });
    pushHits(
      members.map((member) => ({
        id: member.user.id,
        type: "member",
        title: member.workspaceDisplayName ?? member.user.displayName ?? member.user.email,
        subtitle: member.user.username ? `@${member.user.username}` : member.user.email,
        excerpt: null,
        channelId: null,
        channelName: null,
        conversationId: null,
        messageId: null,
        url: null,
        authorName: null,
        createdAt: null,
      })),
    );
  }

  if (hits.length < limit && (type === "all" || type === "conversations")) {
    const conversations = await prisma.conversation.findMany({
      where: {
        workspaceId,
        deletedAt: null,
        OR: [
          { title: { contains: q, mode: "insensitive" } },
          { description: { contains: q, mode: "insensitive" } },
        ],
      },
      take: limit - hits.length,
      orderBy: { updatedAt: "desc" },
      select: { id: true, title: true, status: true, updatedAt: true },
    });
    pushHits(
      conversations.map((conversation) => ({
        id: conversation.id,
        type: "conversation",
        title: conversation.title,
        subtitle: conversation.status,
        excerpt: null,
        channelId: null,
        channelName: null,
        conversationId: conversation.id,
        messageId: null,
        url: null,
        authorName: null,
        createdAt: conversation.updatedAt.toISOString(),
      })),
    );
  }

  if (hits.length < limit && (type === "all" || type === "links" || query.hasLink)) {
    const links = await prisma.messageLink.findMany({
      where: {
        workspaceId,
        channelId: { in: [...accessibleChannelIds] },
        OR: [
          { url: { contains: q, mode: "insensitive" } },
          { domain: { contains: q, mode: "insensitive" } },
        ],
      },
      take: limit - hits.length,
      orderBy: { createdAt: "desc" },
      include: {
        message: {
          select: {
            id: true,
            channelId: true,
            author: { select: { displayName: true } },
            channel: { select: { name: true } },
          },
        },
      },
    });
    pushHits(
      links.map((link) => ({
        id: link.id,
        type: "link",
        title: link.domain ?? link.url,
        subtitle: link.message.channel.name ? `#${link.message.channel.name}` : null,
        excerpt: link.url,
        channelId: link.channelId,
        channelName: link.message.channel.name,
        conversationId: null,
        messageId: link.message.id,
        url: link.url,
        authorName: link.message.author.displayName,
        createdAt: link.createdAt.toISOString(),
      })),
    );
  }

  if (hits.length < limit && (type === "all" || type === "messages") && !query.hasLink) {
    const needle = foldForSearch(q);
    let cursor: { createdAt: Date; id: string } | null = null;
    let scanned = 0;
    while (hits.length < limit && scanned < MESSAGE_SCAN_MAX) {
      const batch: Array<{
        id: string;
        channelId: string;
        encryptedContent: string;
        contentIv: string;
        contentAuthTag: string;
        encryptionKeyVersion: number;
        createdAt: Date;
        author: { id: string; displayName: string | null };
        channel: { name: string };
      }> = await prisma.message.findMany({
        where: {
          deletedAt: null,
          channelId: { in: [...accessibleChannelIds] },
          ...(query.channelId ? { channelId: query.channelId } : {}),
          ...(query.authorId ? { authorId: query.authorId } : {}),
          ...(query.before ? { createdAt: { lt: new Date(query.before) } } : {}),
          ...(query.after ? { createdAt: { gt: new Date(query.after) } } : {}),
          ...(cursor
            ? {
                OR: [
                  { createdAt: { lt: cursor.createdAt } },
                  { createdAt: cursor.createdAt, id: { lt: cursor.id } },
                ],
              }
            : {}),
        },
        take: MESSAGE_SCAN_BATCH,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: {
          id: true,
          channelId: true,
          encryptedContent: true,
          contentIv: true,
          contentAuthTag: true,
          encryptionKeyVersion: true,
          createdAt: true,
          author: { select: { id: true, displayName: true } },
          channel: { select: { name: true } },
        },
      });
      if (batch.length === 0) break;
      scanned += batch.length;
      for (const message of batch) {
        if (hits.length >= limit) break;
        let content: string;
        try {
          content = decryptMessageContent(message);
        } catch {
          continue;
        }
        if (!foldForSearch(content).includes(needle)) continue;
        pushHits([
          {
            id: message.id,
            type: "message",
            title:
              memberDisplayNames.get(message.author.id) ?? message.author.displayName ?? "Message",
            subtitle: `#${message.channel.name}`,
            excerpt: excerpt(content, q),
            channelId: message.channelId,
            channelName: message.channel.name,
            conversationId: null,
            messageId: message.id,
            url: null,
            authorName: message.author.displayName,
            createdAt: message.createdAt.toISOString(),
          },
        ]);
      }
      const last = batch.at(-1)!;
      cursor = { createdAt: last.createdAt, id: last.id };
      if (batch.length < MESSAGE_SCAN_BATCH) break;
    }
  }

  return {
    hits: hits.slice(0, limit),
    nextCursor: hits.length >= limit ? (hits.at(-1)?.id ?? null) : null,
  };
}
