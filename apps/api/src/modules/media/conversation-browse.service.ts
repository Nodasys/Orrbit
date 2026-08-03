import type {
  ConversationContentItemDTO,
  ConversationContentPageDTO,
  ConversationContentQuery,
  MediaCategory,
} from "@orrbit/shared";
import { publicBaseUrl } from "../../config/env.js";
import { ForbiddenError, NotFoundError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { toMediaAttachmentDTO } from "./media-mapper.js";

async function assertDmMember(userId: string, conversationId: string): Promise<void> {
  const member = await prisma.dmMember.findFirst({
    where: { conversationId, userId, leftAt: null },
    select: { id: true },
  });
  if (!member) throw new ForbiddenError("Not a conversation member");
}

async function assertChannelMember(userId: string, channelId: string): Promise<void> {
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

function decodeCursor(cursor?: string): { createdAt: Date; id: string } | null {
  if (!cursor) return null;
  try {
    const [ts, id] = Buffer.from(cursor, "base64url").toString("utf8").split("|");
    if (!ts || !id) return null;
    return { createdAt: new Date(ts), id };
  } catch {
    return null;
  }
}

function encodeCursor(createdAt: Date, id: string): string {
  return Buffer.from(`${createdAt.toISOString()}|${id}`, "utf8").toString("base64url");
}

export async function listConversationContent(
  userId: string,
  scope: { dmConversationId?: string; channelId?: string },
  query: ConversationContentQuery,
): Promise<ConversationContentPageDTO> {
  if (scope.dmConversationId) await assertDmMember(userId, scope.dmConversationId);
  if (scope.channelId) await assertChannelMember(userId, scope.channelId);
  if (!scope.dmConversationId && !scope.channelId) {
    throw new NotFoundError("Conversation scope required");
  }

  if (query.tab === "links") {
    return listLinks(userId, scope, query);
  }

  const categories = tabCategories(query.tab);
  const cursor = decodeCursor(query.cursor);
  const take = query.limit;

  const links = await prisma.mediaMessageLink.findMany({
    where: {
      ...(scope.dmConversationId
        ? { dmMessage: { conversationId: scope.dmConversationId, deletedAt: null } }
        : { channelMessage: { channelId: scope.channelId!, deletedAt: null } }),
      mediaAttachment: {
        deletedAt: null,
        mediaCategory: { in: categories },
        ...(query.senderId
          ? {
              OR: [
                { messageLinks: { some: { dmMessage: { senderId: query.senderId } } } },
                { uploaderId: query.senderId },
              ],
            }
          : {}),
        ...(query.from || query.to
          ? {
              createdAt: {
                ...(query.from ? { gte: new Date(query.from) } : {}),
                ...(query.to ? { lte: new Date(query.to) } : {}),
              },
            }
          : {}),
      },
      ...(cursor
        ? {
            OR: [
              { createdAt: { lt: cursor.createdAt } },
              { createdAt: cursor.createdAt, id: { lt: cursor.id } },
            ],
          }
        : {}),
    },
    include: {
      mediaAttachment: true,
      dmMessage: {
        select: {
          id: true,
          senderId: true,
          createdAt: true,
          sender: { select: { displayName: true } },
          temporaryPolicy: { select: { kind: true, state: true } },
        },
      },
      channelMessage: {
        select: {
          id: true,
          authorId: true,
          createdAt: true,
          author: { select: { displayName: true } },
        },
      },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: take + 1,
  });

  const page = links.slice(0, take);
  const items: ConversationContentItemDTO[] = [];
  for (const link of page) {
    const att = link.mediaAttachment;
    if (
      link.dmMessage?.temporaryPolicy?.state === "expired" ||
      link.dmMessage?.temporaryPolicy?.state === "deleted"
    ) {
      continue;
    }
    const dto = toMediaAttachmentDTO({
      ...att,
      sortOrder: link.sortOrder,
      caption: link.caption,
      isSpoiler: link.isSpoiler,
    });
    items.push({
      attachmentId: att.id,
      messageId: link.dmMessageId ?? link.channelMessageId!,
      conversationId: scope.dmConversationId ?? null,
      channelId: scope.channelId ?? null,
      senderId: link.dmMessage?.senderId ?? link.channelMessage?.authorId ?? null,
      senderName:
        link.dmMessage?.sender.displayName ?? link.channelMessage?.author.displayName ?? null,
      createdAt: (
        link.dmMessage?.createdAt ??
        link.channelMessage?.createdAt ??
        link.createdAt
      ).toISOString(),
      mediaCategory: att.mediaCategory,
      filename: att.originalFilename,
      mimeType: att.detectedMimeType,
      sizeBytes: Number(att.optimizedSizeBytes ?? att.originalSizeBytes),
      durationMs: att.durationMs,
      width: att.width,
      height: att.height,
      pageCount: att.pageCount,
      url: null,
      domain: null,
      previewStatus: att.previewStatus,
      searchIndexStatus: att.searchIndexStatus,
      isSpoiler: link.isSpoiler,
      thumbnailUrl: link.isSpoiler
        ? null
        : (dto.urls.thumbnail ?? dto.urls.poster ?? dto.urls.preview ?? null),
      attachment: dto,
    });
  }

  const last = page[page.length - 1];
  return {
    tab: query.tab,
    items,
    nextCursor: links.length > take && last ? encodeCursor(last.createdAt, last.id) : null,
  };
}

async function listLinks(
  _userId: string,
  scope: { dmConversationId?: string; channelId?: string },
  query: ConversationContentQuery,
): Promise<ConversationContentPageDTO> {
  const cursor = decodeCursor(query.cursor);
  const take = query.limit;

  if (scope.dmConversationId) {
    const messages = await prisma.dmMessage.findMany({
      where: {
        conversationId: scope.dmConversationId,
        deletedAt: null,
        ...(cursor
          ? {
              OR: [
                { createdAt: { lt: cursor.createdAt } },
                { createdAt: cursor.createdAt, id: { lt: cursor.id } },
              ],
            }
          : {}),
      },
      select: {
        id: true,
        createdAt: true,
        senderId: true,
        searchText: true,
        sender: { select: { displayName: true } },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: take * 3,
    });

    const items: ConversationContentItemDTO[] = [];
    for (const msg of messages) {
      const urls = extractUrls(msg.searchText ?? "");
      for (const url of urls) {
        items.push({
          attachmentId: null,
          messageId: msg.id,
          conversationId: scope.dmConversationId!,
          channelId: null,
          senderId: msg.senderId,
          senderName: msg.sender.displayName,
          createdAt: msg.createdAt.toISOString(),
          mediaCategory: "link",
          filename: null,
          mimeType: null,
          sizeBytes: null,
          durationMs: null,
          width: null,
          height: null,
          pageCount: null,
          url,
          domain: safeDomain(url),
          previewStatus: null,
          searchIndexStatus: null,
          isSpoiler: false,
          thumbnailUrl: null,
          attachment: null,
        });
        if (items.length >= take) break;
      }
      if (items.length >= take) break;
    }
    const lastMsg = messages[Math.min(messages.length, take) - 1];
    return {
      tab: "links",
      items: items.slice(0, take),
      nextCursor:
        messages.length > take && lastMsg ? encodeCursor(lastMsg.createdAt, lastMsg.id) : null,
    };
  }

  // Channel links: reuse MessageLink table when present.
  const links = await prisma.messageLink.findMany({
    where: {
      message: { channelId: scope.channelId!, deletedAt: null },
      ...(cursor
        ? {
            OR: [
              { createdAt: { lt: cursor.createdAt } },
              { createdAt: cursor.createdAt, id: { lt: cursor.id } },
            ],
          }
        : {}),
    },
    include: {
      message: {
        select: {
          id: true,
          authorId: true,
          createdAt: true,
          author: { select: { displayName: true } },
        },
      },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: take + 1,
  });

  const page = links.slice(0, take);
  return {
    tab: "links",
    items: page.map((link) => ({
      attachmentId: null,
      messageId: link.messageId,
      conversationId: null,
      channelId: scope.channelId!,
      senderId: link.message.authorId,
      senderName: link.message.author.displayName,
      createdAt: link.message.createdAt.toISOString(),
      mediaCategory: "link" as const,
      filename: null,
      mimeType: null,
      sizeBytes: null,
      durationMs: null,
      width: null,
      height: null,
      pageCount: null,
      url: link.url,
      domain: safeDomain(link.url),
      previewStatus: null,
      searchIndexStatus: null,
      isSpoiler: false,
      thumbnailUrl: null,
      attachment: null,
    })),
    nextCursor:
      links.length > take && page[page.length - 1]
        ? encodeCursor(page[page.length - 1]!.createdAt, page[page.length - 1]!.id)
        : null,
  };
}

function tabCategories(tab: ConversationContentQuery["tab"]): MediaCategory[] {
  switch (tab) {
    case "media":
      return ["image", "video"];
    case "documents":
      return ["document"];
    case "audio":
      return ["audio"];
    case "voice":
      return ["voice"];
    case "files":
      return ["document", "archive", "other"];
    default:
      return ["image", "video", "document", "audio", "voice", "archive", "other"];
  }
}

function extractUrls(text: string): string[] {
  const re = /https?:\/\/[^\s<>"']+/gi;
  return [...new Set((text.match(re) ?? []).map((u) => u.replace(/[),.]+$/, "")))].slice(0, 5);
}

function safeDomain(url: string): string | null {
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}

export async function getAttachmentRichMeta(userId: string, attachmentId: string) {
  const { assertCanAccessAttachment } = await import("./delivery.service.js");
  const attachment = await assertCanAccessAttachment(userId, attachmentId);
  const link = await prisma.mediaMessageLink.findFirst({
    where: { mediaAttachmentId: attachmentId },
    include: {
      dmMessage: {
        select: {
          id: true,
          senderId: true,
          conversationId: true,
          sender: { select: { displayName: true } },
          temporaryPolicy: { select: { kind: true, state: true } },
        },
      },
      channelMessage: {
        select: {
          id: true,
          authorId: true,
          channelId: true,
          author: { select: { displayName: true } },
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  const dto = toMediaAttachmentDTO({
    ...attachment,
    caption: link?.caption,
    isSpoiler: link?.isSpoiler,
  });

  return {
    attachment: dto,
    metadataStatus: attachment.metadataStatus,
    previewStatus: attachment.previewStatus,
    textExtractStatus: attachment.textExtractStatus,
    searchIndexStatus: attachment.searchIndexStatus,
    sheetCount: attachment.sheetCount,
    slideCount: attachment.slideCount,
    archiveEntryCount: attachment.archiveEntryCount,
    archiveUncompressedBytes:
      attachment.archiveUncompressedBytes != null
        ? Number(attachment.archiveUncompressedBytes)
        : null,
    detectedLanguage: attachment.detectedLanguage,
    detectedCodeLanguage: attachment.detectedCodeLanguage,
    previewExcerpt: link?.isSpoiler ? null : attachment.previewExcerpt,
    extractedTextBytes: attachment.extractedTextBytes,
    lastIndexedAt: attachment.lastIndexedAt?.toISOString() ?? null,
    messageId: link?.dmMessageId ?? link?.channelMessageId ?? null,
    conversationId: link?.dmMessage?.conversationId ?? attachment.dmConversationId,
    channelId: link?.channelMessage?.channelId ?? attachment.channelId,
    senderId: link?.dmMessage?.senderId ?? link?.channelMessage?.authorId ?? attachment.uploaderId,
    senderName:
      link?.dmMessage?.sender.displayName ?? link?.channelMessage?.author.displayName ?? null,
    isSpoiler: Boolean(link?.isSpoiler),
    isTemporary: Boolean(link?.dmMessage?.temporaryPolicy),
    isViewOnce: link?.dmMessage?.temporaryPolicy?.kind === "view_once",
  };
}

export async function getAttachmentTextExcerpt(userId: string, attachmentId: string) {
  const { assertCanAccessAttachment } = await import("./delivery.service.js");
  const attachment = await assertCanAccessAttachment(userId, attachmentId);
  const extract = await prisma.documentExtract.findUnique({
    where: { mediaAttachmentId: attachmentId },
    include: {
      segments: { orderBy: { sequence: "asc" }, take: 40 },
    },
  });
  const link = await prisma.mediaMessageLink.findFirst({
    where: { mediaAttachmentId: attachmentId },
    select: { isSpoiler: true },
  });
  if (link?.isSpoiler) {
    return {
      attachmentId,
      status: attachment.textExtractStatus,
      language: null,
      excerpt: "",
      totalChars: 0,
      segments: [],
    };
  }
  if (!extract) {
    return {
      attachmentId,
      status: attachment.textExtractStatus,
      language: null,
      excerpt: attachment.previewExcerpt ?? "",
      totalChars: 0,
      segments: [],
    };
  }
  return {
    attachmentId,
    status: extract.status,
    language: extract.language,
    excerpt: (attachment.previewExcerpt ?? extract.segments[0]?.content ?? "").slice(0, 500),
    totalChars: extract.totalChars,
    segments: extract.segments.map((s) => ({
      id: s.id,
      kind: s.kind,
      sequence: s.sequence,
      label: s.label,
      startRef: s.startRef,
      endRef: s.endRef,
      preview: s.content.slice(0, 240),
    })),
  };
}

void publicBaseUrl;
