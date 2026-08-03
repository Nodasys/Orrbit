import type {
  AttachmentSearchHitDTO,
  AttachmentSearchQuery,
  AttachmentSearchResultDTO,
  DocumentSearchQuery,
} from "@orrbit/shared";
import { DISCOVERY_LIMITS } from "@orrbit/shared";
import { ForbiddenError, NotFoundError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { assertCanAccessAttachment } from "./delivery.service.js";

function escapeLike(value: string): string {
  return value.replace(/[%_\\]/g, "\\$&");
}

function highlight(text: string, query: string): string {
  const max = DISCOVERY_LIMITS.MAX_SEARCH_EXCERPT_CHARS;
  const lower = text.toLowerCase();
  const needle = query.toLowerCase();
  const index = lower.indexOf(needle);
  if (index === -1) {
    return text.slice(0, max) + (text.length > max ? "…" : "");
  }
  const start = Math.max(0, index - 40);
  const slice = text.slice(start, start + max);
  const rel = index - start;
  const before = slice.slice(0, rel);
  const match = slice.slice(rel, rel + query.length);
  const after = slice.slice(rel + query.length);
  return `${start > 0 ? "…" : ""}${before}«${match}»${after}${text.length > start + max ? "…" : ""}`;
}

async function assertDmAccess(userId: string, conversationId: string): Promise<void> {
  const member = await prisma.dmMember.findFirst({
    where: { conversationId, userId, leftAt: null },
    select: { id: true },
  });
  if (!member) throw new ForbiddenError("Not a conversation member");
}

async function assertChannelAccess(userId: string, channelId: string): Promise<void> {
  const channel = await prisma.channel.findFirst({
    where: { id: channelId, deletedAt: null },
    select: { workspaceId: true },
  });
  if (!channel) throw new NotFoundError("Channel not found");
  const member = await prisma.workspaceMember.findFirst({
    where: { workspaceId: channel.workspaceId, userId },
    select: { id: true },
  });
  if (!member) throw new ForbiddenError("Not a workspace member");
}

export async function searchAttachments(
  userId: string,
  query: AttachmentSearchQuery,
): Promise<AttachmentSearchResultDTO> {
  if (query.conversationId) await assertDmAccess(userId, query.conversationId);
  if (query.channelId) await assertChannelAccess(userId, query.channelId);

  const limit = query.limit;
  const q = query.q.trim();
  const categoryFilter = categoryWhere(query.filter);

  // Authorized DM conversation IDs for this user.
  const dmMemberships = await prisma.dmMember.findMany({
    where: { userId, leftAt: null },
    select: { conversationId: true },
  });
  const dmIds = dmMemberships.map((m) => m.conversationId);
  const scopedDm = query.conversationId ? [query.conversationId] : dmIds;

  const ftsRows = await prisma.$queryRaw<
    Array<{
      attachment_id: string;
      content: string;
      label: string | null;
      kind: string;
      start_ref: number | null;
      rank: number;
      filename: string;
      media_category: string;
      created_at: Date;
      dm_conversation_id: string | null;
      channel_id: string | null;
      search_index_status: string;
    }>
  >`
    SELECT
      a.id AS attachment_id,
      s.content,
      s.label,
      s.kind::text,
      s."startRef" AS start_ref,
      ts_rank(s.search_vector, plainto_tsquery('simple', ${q})) AS rank,
      a."originalFilename" AS filename,
      a."mediaCategory"::text AS media_category,
      a."createdAt" AS created_at,
      a."dmConversationId" AS dm_conversation_id,
      a."channelId" AS channel_id,
      a."searchIndexStatus"::text AS search_index_status
    FROM "DocumentTextSegment" s
    INNER JOIN "DocumentExtract" e ON e.id = s."documentExtractId"
    INNER JOIN "MediaAttachment" a ON a.id = e."mediaAttachmentId"
    WHERE a."deletedAt" IS NULL
      AND a."searchIndexStatus" = 'ready'
      AND a."expiresAt" IS NULL
      AND (
        (a."dmConversationId" = ANY(${scopedDm}::uuid[]) AND a."dmConversationId" IS NOT NULL)
        OR (a."channelId" IS NOT NULL AND a."uploaderId" = ${userId}::uuid)
      )
      AND (${query.channelId ?? null}::uuid IS NULL OR a."channelId" = ${query.channelId ?? null}::uuid)
      AND (${query.conversationId ?? null}::uuid IS NULL OR a."dmConversationId" = ${query.conversationId ?? null}::uuid)
      AND s.search_vector @@ plainto_tsquery('simple', ${q})
    ORDER BY
      (CASE WHEN a."originalFilename" ILIKE ${"%" + escapeLike(q) + "%"} THEN 1 ELSE 0 END) DESC,
      rank DESC,
      a."createdAt" DESC
    LIMIT ${limit}
  `;

  const hits: AttachmentSearchHitDTO[] = [];
  for (const row of ftsRows) {
    if (categoryFilter && !categoryFilter.includes(row.media_category)) continue;
    const link = await prisma.mediaMessageLink.findFirst({
      where: { mediaAttachmentId: row.attachment_id },
      include: {
        dmMessage: {
          select: {
            id: true,
            senderId: true,
            sender: { select: { displayName: true } },
            temporaryPolicy: { select: { kind: true, state: true } },
          },
        },
        channelMessage: {
          select: { id: true, authorId: true, author: { select: { displayName: true } } },
        },
      },
      orderBy: { createdAt: "desc" },
    });
    const temp = link?.dmMessage?.temporaryPolicy;
    if (temp && temp.state !== "active") continue;

    const isSpoiler = Boolean(link?.isSpoiler);
    const excerptRaw = isSpoiler ? "••• spoiler content •••" : row.content;
    hits.push({
      attachmentId: row.attachment_id,
      messageId: link?.dmMessageId ?? link?.channelMessageId ?? null,
      conversationId: row.dm_conversation_id,
      channelId: row.channel_id,
      senderId: link?.dmMessage?.senderId ?? link?.channelMessage?.authorId ?? null,
      senderName:
        link?.dmMessage?.sender.displayName ?? link?.channelMessage?.author.displayName ?? null,
      createdAt: row.created_at.toISOString(),
      mediaCategory: row.media_category as AttachmentSearchHitDTO["mediaCategory"],
      filename: row.filename,
      excerpt: excerptRaw.slice(0, DISCOVERY_LIMITS.MAX_SEARCH_EXCERPT_CHARS),
      highlight: isSpoiler ? "•••" : highlight(row.content, q),
      locationLabel: row.label,
      locationKind: row.kind,
      locationRef: row.start_ref,
      isSpoiler,
      isTemporary: Boolean(link?.dmMessage?.temporaryPolicy),
      searchIndexStatus: row.search_index_status as AttachmentSearchHitDTO["searchIndexStatus"],
      rank: Number(row.rank),
    });
  }

  // Filename fallback for attachments not yet fully indexed.
  if (hits.length < limit) {
    const filenameHits = await prisma.mediaAttachment.findMany({
      where: {
        deletedAt: null,
        OR: [
          { dmConversationId: { in: scopedDm } },
          { channelId: { not: null }, uploaderId: userId },
        ],
        ...(query.conversationId ? { dmConversationId: query.conversationId } : {}),
        ...(query.channelId ? { channelId: query.channelId } : {}),
        originalFilename: { contains: q, mode: "insensitive" },
        ...(categoryFilter ? { mediaCategory: { in: categoryFilter as never[] } } : {}),
      },
      take: limit - hits.length,
      orderBy: { createdAt: "desc" },
    });
    const seen = new Set(hits.map((h) => h.attachmentId));
    for (const att of filenameHits) {
      if (seen.has(att.id)) continue;
      hits.push({
        attachmentId: att.id,
        messageId: null,
        conversationId: att.dmConversationId,
        channelId: att.channelId,
        senderId: att.uploaderId,
        senderName: null,
        createdAt: att.createdAt.toISOString(),
        mediaCategory: att.mediaCategory,
        filename: att.originalFilename,
        excerpt: att.originalFilename,
        highlight: highlight(att.originalFilename, q),
        locationLabel: null,
        locationKind: "filename",
        locationRef: null,
        isSpoiler: false,
        isTemporary: false,
        searchIndexStatus: att.searchIndexStatus,
        rank: 2,
      });
    }
  }

  const indexingInProgress = await prisma.mediaAttachment.count({
    where: {
      deletedAt: null,
      searchIndexStatus: { in: ["queued", "extracting", "indexing"] },
      OR: [{ dmConversationId: { in: scopedDm } }, { uploaderId: userId }],
    },
  });

  return {
    query: q,
    filter: query.filter,
    hits: hits.slice(0, limit),
    nextCursor: null,
    indexingInProgress: indexingInProgress > 0,
  };
}

export async function searchInsideDocument(
  userId: string,
  attachmentId: string,
  query: DocumentSearchQuery,
): Promise<AttachmentSearchResultDTO> {
  await assertCanAccessAttachment(userId, attachmentId);
  return searchAttachments(userId, {
    q: query.q,
    filter: "all",
    limit: query.limit,
    conversationId: undefined,
    channelId: undefined,
  }).then(async (result) => {
    const extract = await prisma.documentExtract.findUnique({
      where: { mediaAttachmentId: attachmentId },
      include: { segments: { orderBy: { sequence: "asc" } } },
    });
    if (!extract) {
      return { ...result, hits: [], indexingInProgress: false };
    }
    const q = query.q.toLowerCase();
    const hits: AttachmentSearchHitDTO[] = [];
    for (const segment of extract.segments) {
      if (!segment.content.toLowerCase().includes(q)) continue;
      hits.push({
        attachmentId,
        messageId: null,
        conversationId: null,
        channelId: null,
        senderId: null,
        senderName: null,
        createdAt: null,
        mediaCategory: null,
        filename: null,
        excerpt: segment.content.slice(0, DISCOVERY_LIMITS.MAX_SEARCH_EXCERPT_CHARS),
        highlight: highlight(segment.content, query.q),
        locationLabel: segment.label,
        locationKind: segment.kind,
        locationRef: segment.startRef,
        isSpoiler: false,
        isTemporary: false,
        searchIndexStatus: "ready",
        rank: 1,
      });
      if (hits.length >= query.limit) break;
    }
    return {
      query: query.q,
      filter: "all",
      hits,
      nextCursor: null,
      indexingInProgress: false,
    };
  });
}

function categoryWhere(filter: AttachmentSearchQuery["filter"]): string[] | null {
  switch (filter) {
    case "images":
      return ["image"];
    case "videos":
      return ["video"];
    case "audio":
      return ["audio"];
    case "voice":
      return ["voice"];
    case "documents":
      return ["document"];
    case "archives":
      return ["archive"];
    case "media":
      return ["image", "video"];
    case "pdf":
    case "code":
    case "links":
    case "all":
    default:
      return null;
  }
}
