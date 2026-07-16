import type { DmSearchHitDTO, DmSearchQuery } from "@orrbit/shared";
import { prisma } from "../../lib/prisma.js";
import { requireActiveDmMember } from "./dm-access.js";
import { toDmUserSummary } from "./dm-mapper.js";

export async function searchInConversation(
  userId: string,
  conversationId: string,
  query: DmSearchQuery,
): Promise<{ hits: DmSearchHitDTO[]; nextCursor: string | null }> {
  const member = await requireActiveDmMember(userId, conversationId);

  const pinnedIds = query.pinnedOnly
    ? (
        await prisma.dmPinnedMessage.findMany({
          where: { conversationId },
          select: { messageId: true },
        })
      ).map((p) => p.messageId)
    : null;

  const rows = await prisma.dmMessage.findMany({
    where: {
      conversationId,
      deletedForEveryone: false,
      deletedAt: null,
      type: "text",
      searchText: { contains: query.q, mode: "insensitive" },
      ...(member.historyCutoffAt
        ? { createdAt: { gte: member.historyCutoffAt } }
        : {}),
      ...(query.senderId ? { senderId: query.senderId } : {}),
      ...(query.onlyMine ? { senderId: userId } : {}),
      ...(query.repliesOnly ? { replyToMessageId: { not: null } } : {}),
      ...(query.editedOnly ? { editedAt: { not: null } } : {}),
      ...(query.hasReactions ? { reactions: { some: {} } } : {}),
      ...(pinnedIds ? { id: { in: pinnedIds } } : {}),
      ...(query.from || query.to
        ? {
            createdAt: {
              ...(query.from ? { gte: new Date(query.from) } : {}),
              ...(query.to ? { lte: new Date(query.to) } : {}),
            },
          }
        : {}),
      hides: { none: { userId } },
    },
    include: {
      sender: {
        select: {
          id: true,
          username: true,
          displayName: true,
          avatarUrl: true,
          customStatus: true,
          presenceStatus: true,
        },
      },
      conversation: { select: { name: true } },
    },
    orderBy: { createdAt: "desc" },
    take: query.limit + 1,
  });

  const page = rows.slice(0, query.limit);
  return {
    hits: page.map((row) => ({
      messageId: row.id,
      conversationId: row.conversationId,
      conversationName: row.conversation.name,
      sender: toDmUserSummary(row.sender),
      preview: (row.searchText ?? "").slice(0, 160),
      createdAt: row.createdAt.toISOString(),
    })),
    nextCursor: rows.length > query.limit ? page[page.length - 1]!.id : null,
  };
}

export async function searchAllDm(
  userId: string,
  query: DmSearchQuery,
): Promise<{ hits: DmSearchHitDTO[]; nextCursor: string | null }> {
  const memberships = await prisma.dmMember.findMany({
    where: { userId, leftAt: null, acceptedAt: { not: null } },
    select: { conversationId: true, historyCutoffAt: true },
  });
  if (memberships.length === 0) return { hits: [], nextCursor: null };

  const conversationIds = memberships.map((m) => m.conversationId);
  const cutoffByConv = new Map(
    memberships.map((m) => [m.conversationId, m.historyCutoffAt]),
  );

  const rows = await prisma.dmMessage.findMany({
    where: {
      conversationId: { in: conversationIds },
      deletedForEveryone: false,
      deletedAt: null,
      type: "text",
      searchText: { contains: query.q, mode: "insensitive" },
      hides: { none: { userId } },
      ...(query.onlyMine ? { senderId: userId } : {}),
    },
    include: {
      sender: {
        select: {
          id: true,
          username: true,
          displayName: true,
          avatarUrl: true,
          customStatus: true,
          presenceStatus: true,
        },
      },
      conversation: { select: { name: true } },
    },
    orderBy: { createdAt: "desc" },
    take: query.limit * 2,
  });

  const filtered = rows.filter((row) => {
    const cutoff = cutoffByConv.get(row.conversationId);
    return !cutoff || row.createdAt >= cutoff;
  }).slice(0, query.limit + 1);

  const page = filtered.slice(0, query.limit);
  return {
    hits: page.map((row) => ({
      messageId: row.id,
      conversationId: row.conversationId,
      conversationName: row.conversation.name,
      sender: toDmUserSummary(row.sender),
      preview: (row.searchText ?? "").slice(0, 160),
      createdAt: row.createdAt.toISOString(),
    })),
    nextCursor: filtered.length > query.limit ? page[page.length - 1]!.id : null,
  };
}
