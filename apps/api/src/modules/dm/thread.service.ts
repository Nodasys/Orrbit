import type { DmMessageDTO, DmMessagePageDTO } from "@orrbit/shared";
import { env } from "../../config/env.js";
import { BadRequestError, ForbiddenError, NotFoundError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { requireActiveDmMember, requireDmMessageAccess } from "./dm-access.js";
import { toDmMessageDTO } from "./dm-mapper.js";
import {
  emitDmThreadReplyCreated,
  emitDmThreadSummaryUpdated,
} from "./dm-emitter.js";

export async function ensureThreadRoot(
  userId: string,
  messageId: string,
): Promise<{ rootId: string; conversationId: string }> {
  if (!env.DM_THREADS_ENABLED) throw new ForbiddenError("Threads are disabled");
  const { message } = await requireDmMessageAccess(userId, messageId);
  if (message.type !== "text") throw new BadRequestError("Cannot open a thread on a system message");
  if (message.deletedForEveryone) throw new BadRequestError("Cannot open a thread on a deleted message");

  const rootId = message.parentId ?? message.id;
  if (message.parentId) {
    const root = await prisma.dmMessage.findUnique({ where: { id: rootId } });
    if (!root || root.parentId) throw new BadRequestError("Invalid thread root");
  }

  await prisma.dmThreadFollower.upsert({
    where: { userId_rootMessageId: { userId, rootMessageId: rootId } },
    create: { userId, rootMessageId: rootId },
    update: {},
  });

  return { rootId, conversationId: message.conversationId };
}

export async function listThreadReplies(
  userId: string,
  rootMessageId: string,
  query: { before?: string; after?: string; limit: number },
): Promise<DmMessagePageDTO> {
  if (!env.DM_THREADS_ENABLED) throw new ForbiddenError("Threads are disabled");
  const { message } = await requireDmMessageAccess(userId, rootMessageId);
  if (message.parentId) throw new BadRequestError("Message is not a thread root");

  const where: {
    conversationId: string;
    parentId: string;
    createdAt?: { lt?: Date; gt?: Date };
  } = {
    conversationId: message.conversationId,
    parentId: rootMessageId,
  };

  if (query.before) {
    const cursor = await prisma.dmMessage.findUnique({
      where: { id: query.before },
      select: { createdAt: true },
    });
    if (cursor) where.createdAt = { ...(where.createdAt ?? {}), lt: cursor.createdAt };
  }
  if (query.after) {
    const cursor = await prisma.dmMessage.findUnique({
      where: { id: query.after },
      select: { createdAt: true },
    });
    if (cursor) where.createdAt = { ...(where.createdAt ?? {}), gt: cursor.createdAt };
  }

  const rows = await prisma.dmMessage.findMany({
    where,
    orderBy: query.after ? { sequence: "asc" } : { sequence: "desc" },
    take: query.limit + 1,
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
      replyToMessage: {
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
        },
      },
      reactions: { select: { emoji: true, emojiUnified: true, userId: true } },
      mediaLinks: {
        orderBy: { sortOrder: "asc" },
        include: { mediaAttachment: true },
      },
      quotations: {
        orderBy: { sortOrder: "asc" },
        include: {
          snapshotAuthor: {
            select: {
              id: true,
              username: true,
              displayName: true,
              avatarUrl: true,
              customStatus: true,
              presenceStatus: true,
            },
          },
          quotedMessage: { select: { deletedAt: true, deletedForEveryone: true } },
        },
      },
      forwardedFrom: {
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
        },
      },
      _count: { select: { revisions: true } },
    },
  });

  const page = rows.slice(0, query.limit);
  const ordered = query.after ? page : [...page].reverse();
  const messages = await Promise.all(ordered.map((row) => toDmMessageDTO(row, userId)));

  return {
    messages,
    hasMore: rows.length > query.limit,
    nextCursor: page.length ? page[page.length - 1]!.id : null,
  };
}

export async function followThread(
  userId: string,
  rootMessageId: string,
  muted?: boolean,
): Promise<{ followed: boolean; muted: boolean }> {
  const { rootId } = await ensureThreadRoot(userId, rootMessageId);
  await prisma.dmThreadFollower.upsert({
    where: { userId_rootMessageId: { userId, rootMessageId: rootId } },
    create: {
      userId,
      rootMessageId: rootId,
      mutedAt: muted ? new Date() : null,
    },
    update: {
      mutedAt: muted === true ? new Date() : muted === false ? null : undefined,
    },
  });
  return { followed: true, muted: Boolean(muted) };
}

export async function unfollowThread(userId: string, rootMessageId: string): Promise<void> {
  await requireDmMessageAccess(userId, rootMessageId);
  await prisma.dmThreadFollower.deleteMany({
    where: { userId, rootMessageId },
  });
}

export async function bumpThreadMeta(
  rootId: string,
  reply: DmMessageDTO,
): Promise<void> {
  const root = await prisma.dmMessage.update({
    where: { id: rootId },
    data: {
      threadReplyCount: { increment: 1 },
      lastThreadReplyAt: new Date(),
    },
    select: {
      id: true,
      conversationId: true,
      threadReplyCount: true,
      lastThreadReplyAt: true,
    },
  });

  emitDmThreadReplyCreated(root.conversationId, {
    rootMessageId: rootId,
    message: reply,
  });
  emitDmThreadSummaryUpdated(root.conversationId, {
    rootMessageId: rootId,
    replyCount: root.threadReplyCount,
    lastReplyAt: root.lastThreadReplyAt?.toISOString() ?? null,
  });
}

export async function autoFollowThreadParticipants(
  rootId: string,
  userIds: string[],
): Promise<void> {
  for (const userId of userIds) {
    await prisma.dmThreadFollower.upsert({
      where: { userId_rootMessageId: { userId, rootMessageId: rootId } },
      create: { userId, rootMessageId: rootId },
      update: {},
    });
  }
}

export async function getRootOrThrow(messageId: string) {
  const message = await prisma.dmMessage.findUnique({ where: { id: messageId } });
  if (!message) throw new NotFoundError("Message not found");
  if (message.parentId) {
    const root = await prisma.dmMessage.findUnique({ where: { id: message.parentId } });
    if (!root || root.parentId) throw new BadRequestError("Invalid thread nesting");
    return root;
  }
  return message;
}

export async function requireActiveMemberOnRoot(userId: string, rootMessageId: string) {
  const root = await getRootOrThrow(rootMessageId);
  await requireActiveDmMember(userId, root.conversationId);
  return root;
}
