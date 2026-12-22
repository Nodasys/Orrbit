import type { ClientCapability } from "@orrbit/shared";
import {
  type CreateDmMessageInput,
  DM_LIMITS,
  type DmMessageDTO,
  type DmMessagePageDTO,
  isE2eeProductionReady,
  type ListDmMessagesQuery,
  MEDIA_LIMITS,
  previewText,
  redactSpoilers,
  type UpdateDmMessageInput,
} from "@orrbit/shared";
import { env } from "../../config/env.js";
import { enforceMessageAbuse } from "../../lib/abuse.js";
import { AppError, BadRequestError, ForbiddenError, NotFoundError } from "../../lib/errors.js";
import { decryptMessageContent, toEncryptedMessageFields } from "../../lib/message-crypto.js";
import { increment } from "../../lib/metrics.js";
import { prisma } from "../../lib/prisma.js";
import { redis } from "../../lib/redis.js";
import { recordSecurityAudit } from "../../lib/security-audit.js";
import { getInstalledVersion } from "../../lib/version.js";
import { resolveDmSendRoute } from "../e2ee/e2ee-routing.js";
import { isFeatureEnabled } from "../feature-flags/feature-flag.service.js";
import { detachMediaFromDmMessage } from "../media/cleanup.service.js";
import { requireActiveDmMember, requireDmMessageAccess } from "./dm-access.js";
import { emitDmMessageCreated, emitDmMessageDeleted, emitDmMessageUpdated } from "./dm-emitter.js";
import { snapshotExcerptFromContent, toDmMessageDTO } from "./dm-mapper.js";
import { notifyDmRecipients } from "./dm-notification.service.js";
import { bumpDmUnread, markDmDelivered } from "./read.service.js";
import { assertCanEditMessage, createRevisionFromMessage } from "./revision.service.js";
import { autoFollowThreadParticipants, bumpThreadMeta } from "./thread.service.js";

const IDEMPOTENCY_TTL = 86_400;

function idemKey(userId: string, conversationId: string, clientMessageId: string): string {
  return `idempotency:dm:${userId}:${conversationId}:${clientMessageId}`;
}

export const messageInclude = {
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
  reactions: {
    select: { emoji: true, emojiUnified: true, userId: true },
  },
  mediaLinks: {
    orderBy: { sortOrder: "asc" as const },
    include: { mediaAttachment: true },
  },
  quotations: {
    orderBy: { sortOrder: "asc" as const },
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
  threadFollowers: { select: { userId: true } },
  _count: { select: { revisions: true } },
} as const;

async function nextSequence(conversationId: string): Promise<bigint> {
  const last = await prisma.dmMessage.findFirst({
    where: { conversationId },
    orderBy: { sequence: "desc" },
    select: { sequence: true },
  });
  return (last?.sequence ?? 0n) + 1n;
}

async function resolveAttachmentSpoilers(
  attachmentIds: string[],
  explicit?: boolean[],
): Promise<boolean[]> {
  if (explicit && explicit.length === attachmentIds.length) return explicit;
  const sessions = await prisma.mediaUploadSession.findMany({
    where: { mediaAttachmentId: { in: attachmentIds } },
    select: { mediaAttachmentId: true, spoiler: true },
  });
  const byId = new Map(sessions.map((s) => [s.mediaAttachmentId!, s.spoiler]));
  return attachmentIds.map((id) => byId.get(id) ?? false);
}

export async function createDmMessage(
  userId: string,
  conversationId: string,
  input: CreateDmMessageInput,
  clientCapabilities: readonly ClientCapability[] = [],
): Promise<DmMessageDTO> {
  const member = await requireActiveDmMember(userId, conversationId);
  const conversation = await prisma.dmConversation.findUnique({
    where: { id: conversationId },
    include: {
      members: { where: { leftAt: null } },
      requests: { where: { status: "PENDING" }, take: 1 },
    },
  });
  if (!conversation) throw new NotFoundError("Conversation not found");

  if (conversation.securityMode !== "SERVER_ENCRYPTED") {
    const featureEnabled = await isFeatureEnabled("e2eeDirectMessageCreationEnabled", {
      userId,
      backendVersion: getInstalledVersion(),
      capabilities: clientCapabilities,
    });
    const route = resolveDmSendRoute({
      securityMode: conversation.securityMode,
      clientCapabilities,
      featureEnabled,
      productionReady: isE2eeProductionReady(),
    });
    if (route.pipeline === "blocked") {
      await recordSecurityAudit({
        userId,
        action: "e2ee.downgrade_prevented",
        metadata: { conversationId, reason: route.reason },
      });
      throw new AppError(409, route.code, "End-to-end encrypted messaging is not available.", {
        reason: route.reason,
      });
    }
  }

  if (conversation.type === "DIRECT" && !member.acceptedAt) {
    throw new ForbiddenError("Accept the message request before replying");
  }

  const peer = conversation.members.find((m) => m.userId !== userId);
  if (peer) {
    const block = await prisma.userBlock.findFirst({
      where: {
        OR: [
          { blockerId: userId, blockedId: peer.userId },
          { blockerId: peer.userId, blockedId: userId },
        ],
      },
    });
    if (block) throw new ForbiddenError("Messaging is blocked");
  }

  const cachedId = await redis
    .get(idemKey(userId, conversationId, input.clientMessageId))
    .catch(() => null);
  if (cachedId) {
    const existing = await prisma.dmMessage.findUnique({
      where: { id: cachedId },
      include: messageInclude,
    });
    if (existing) {
      increment("orrbit_message_idempotency_hits_total");
      return toDmMessageDTO(existing, userId);
    }
  }

  const byUnique = await prisma.dmMessage.findUnique({
    where: {
      senderId_conversationId_clientMessageId: {
        senderId: userId,
        conversationId,
        clientMessageId: input.clientMessageId,
      },
    },
    include: messageInclude,
  });
  if (byUnique) {
    increment("orrbit_message_idempotency_hits_total");
    await redis
      .set(
        idemKey(userId, conversationId, input.clientMessageId),
        byUnique.id,
        "EX",
        IDEMPOTENCY_TTL,
      )
      .catch(() => undefined);
    return toDmMessageDTO(byUnique, userId);
  }

  await enforceMessageAbuse({
    userId,
    scopeId: conversationId,
    content: input.content,
  });

  if (input.replyToMessageId) {
    const replyTarget = await prisma.dmMessage.findFirst({
      where: {
        id: input.replyToMessageId,
        conversationId,
        deletedForEveryone: false,
      },
      select: { id: true },
    });
    if (!replyTarget) throw new NotFoundError("Referenced message not found");
  }

  let parentId: string | null = input.parentId ?? null;
  if (parentId) {
    if (!env.DM_THREADS_ENABLED) throw new ForbiddenError("Threads are disabled");
    const parent = await prisma.dmMessage.findFirst({
      where: { id: parentId, conversationId, deletedForEveryone: false },
      select: { id: true, parentId: true, type: true, senderId: true },
    });
    if (!parent) throw new NotFoundError("Thread root not found");
    if (parent.type !== "text") throw new BadRequestError("Cannot reply in this thread");
    if (parent.parentId) {
      parentId = parent.parentId;
    }
  }

  const quotedMessageIds = input.quotedMessageIds ?? [];
  if (quotedMessageIds.length > env.DM_MULTI_SELECT_LIMIT) {
    throw new BadRequestError(`Too many quotations (max ${env.DM_MULTI_SELECT_LIMIT})`);
  }
  const quoteRows =
    quotedMessageIds.length > 0
      ? await prisma.dmMessage.findMany({
          where: {
            id: { in: quotedMessageIds },
            conversationId,
            deletedForEveryone: false,
          },
          include: {
            sender: {
              select: { id: true, username: true, displayName: true },
            },
          },
        })
      : [];
  if (quoteRows.length !== quotedMessageIds.length) {
    throw new BadRequestError("One or more quoted messages are invalid");
  }

  const attachmentIds = input.attachmentIds ?? [];
  if (attachmentIds.length > MEDIA_LIMITS.MAX_FILES_PER_MESSAGE) {
    throw new BadRequestError("Too many attachments");
  }

  if (attachmentIds.length > 0) {
    const attachments = await prisma.mediaAttachment.findMany({
      where: {
        id: { in: attachmentIds },
        uploaderId: userId,
        deletedAt: null,
        retentionState: "active",
        scanStatus: { in: ["clean", "unavailable"] },
        status: { in: ["ready", "queued", "processing"] },
        OR: [{ dmConversationId: conversationId }, { dmConversationId: null }],
      },
    });
    if (attachments.length !== attachmentIds.length) {
      throw new BadRequestError("One or more attachments are invalid");
    }
  }

  const spoilers = await resolveAttachmentSpoilers(attachmentIds, input.attachmentSpoilers);
  const content = (input.content ?? "").trim();
  const encrypted = toEncryptedMessageFields(content);
  const sequence = await nextSequence(conversationId);
  const quoteById = new Map(quoteRows.map((q) => [q.id, q]));

  const created = await prisma.$transaction(async (tx) => {
    const message = await tx.dmMessage.create({
      data: {
        conversationId,
        senderId: userId,
        type: "text",
        ...encrypted,
        searchText: redactSpoilers(content).slice(0, 2000) || null,
        replyToMessageId: input.replyToMessageId ?? null,
        parentId,
        clientMessageId: input.clientMessageId,
        sequence,
      },
      include: messageInclude,
    });

    for (let i = 0; i < quotedMessageIds.length; i++) {
      const quotedId = quotedMessageIds[i]!;
      const quoted = quoteById.get(quotedId)!;
      const plain = decryptMessageContent(quoted);
      await tx.dmMessageQuotation.create({
        data: {
          messageId: message.id,
          quotedMessageId: quotedId,
          sortOrder: i,
          snapshotExcerpt: snapshotExcerptFromContent(plain, DM_LIMITS.QUOTE_EXCERPT_MAX),
          snapshotAuthorId: quoted.senderId,
        },
      });
    }

    for (let i = 0; i < attachmentIds.length; i++) {
      const mediaAttachmentId = attachmentIds[i]!;
      await tx.mediaMessageLink.create({
        data: {
          mediaAttachmentId,
          dmMessageId: message.id,
          sortOrder: i,
          caption: input.captions?.[i] ?? null,
          isSpoiler: spoilers[i] ?? false,
        },
      });
      await tx.mediaAttachment.update({
        where: { id: mediaAttachmentId },
        data: {
          dmConversationId: conversationId,
          referenceCount: { increment: 1 },
        },
      });
    }

    if (!parentId) {
      await tx.dmConversation.update({
        where: { id: conversationId },
        data: {
          lastMessageAt: message.createdAt,
          lastMessageId: message.id,
        },
      });
    }

    await tx.dmDraft.deleteMany({
      where: { userId, conversationId },
    });

    if (
      conversation.type === "DIRECT" &&
      peer &&
      !peer.acceptedAt &&
      conversation.requests.length === 0
    ) {
      await tx.dmMessageRequest.create({
        data: {
          conversationId,
          fromUserId: userId,
          toUserId: peer.userId,
          status: "PENDING",
        },
      });
    }

    return tx.dmMessage.findUniqueOrThrow({
      where: { id: message.id },
      include: messageInclude,
    });
  });

  await redis
    .set(idemKey(userId, conversationId, input.clientMessageId), created.id, "EX", IDEMPOTENCY_TTL)
    .catch(() => undefined);
  increment("orrbit_messages_accepted_total");

  const dto = await toDmMessageDTO(created, userId);
  if (input.temporary) {
    const { createTemporaryPolicyForMessage } = await import("../composer/temporary.service.js");
    dto.temporary = await createTemporaryPolicyForMessage({
      authorId: userId,
      dmMessageId: created.id,
      temporary: input.temporary,
    });
  }

  if (parentId) {
    const root = await prisma.dmMessage.findUnique({ where: { id: parentId } });
    if (root) {
      await autoFollowThreadParticipants(parentId, [userId, root.senderId]);
      await bumpThreadMeta(parentId, dto);
      const notifyText =
        previewText(content) ||
        (dto.attachments.length > 0 ? `Sent ${dto.attachments.length} attachment(s)` : "");
      await notifyDmRecipients(conversationId, created.id, userId, notifyText, {
        threadRootId: parentId,
      });
    }
  } else {
    emitDmMessageCreated(
      conversationId,
      dto,
      conversation.members.map((member) => member.userId),
    );
    await bumpDmUnread(conversationId, userId, created.id);
    await markDmDelivered(created.id, conversationId, userId);
    const notifyText =
      previewText(content) ||
      (dto.attachments.length > 0 ? `Sent ${dto.attachments.length} attachment(s)` : "");
    await notifyDmRecipients(conversationId, created.id, userId, notifyText);
  }

  return dto;
}

export async function listDmMessages(
  userId: string,
  conversationId: string,
  query: ListDmMessagesQuery,
): Promise<DmMessagePageDTO> {
  const member = await requireActiveDmMember(userId, conversationId);

  const hidden = await prisma.dmMessageHide.findMany({
    where: { userId },
    select: { messageId: true },
  });
  const hiddenIds = new Set(hidden.map((h) => h.messageId));

  if (query.around) {
    return listAround(
      userId,
      conversationId,
      query.around,
      query.limit,
      member.historyCutoffAt,
      hiddenIds,
    );
  }

  const where: {
    conversationId: string;
    parentId: string | null;
    id?: { notIn: string[] };
    createdAt?: { lt?: Date; gt?: Date; gte?: Date };
  } = {
    conversationId,
    parentId: query.parentId === undefined ? null : query.parentId,
  };

  if (hiddenIds.size) {
    where.id = { notIn: [...hiddenIds] };
  }

  if (member.historyCutoffAt) {
    where.createdAt = { ...(where.createdAt ?? {}), gte: member.historyCutoffAt };
  }

  if (query.before) {
    const cursor = await prisma.dmMessage.findUnique({
      where: { id: query.before },
      select: { createdAt: true },
    });
    if (cursor) {
      where.createdAt = { ...(where.createdAt ?? {}), lt: cursor.createdAt };
    }
  }

  if (query.after) {
    const cursor = await prisma.dmMessage.findUnique({
      where: { id: query.after },
      select: { createdAt: true },
    });
    if (cursor) {
      where.createdAt = { ...(where.createdAt ?? {}), gt: cursor.createdAt };
    }
  }

  const rows = await prisma.dmMessage.findMany({
    where,
    orderBy: query.after ? { sequence: "asc" } : { sequence: "desc" },
    take: query.limit + 1,
    include: messageInclude,
  });

  const page = rows.slice(0, query.limit);
  const ordered = query.after ? page : [...page].reverse();

  const messages = await Promise.all(
    ordered.map((row) => toDmMessageDTO(row, userId, { hiddenForMe: false })),
  );

  return {
    messages,
    hasMore: rows.length > query.limit,
    nextCursor: page.length ? page[page.length - 1]!.id : null,
  };
}

async function listAround(
  userId: string,
  conversationId: string,
  aroundId: string,
  limit: number,
  historyCutoffAt: Date | null,
  hiddenIds: Set<string>,
): Promise<DmMessagePageDTO> {
  const anchor = await prisma.dmMessage.findFirst({
    where: { id: aroundId, conversationId, parentId: null },
    select: { createdAt: true, sequence: true },
  });
  if (!anchor) throw new NotFoundError("Message not found");

  const half = Math.max(1, Math.floor(limit / 2));
  const baseWhere = {
    conversationId,
    parentId: null as string | null,
    ...(hiddenIds.size ? { id: { notIn: [...hiddenIds] } } : {}),
    ...(historyCutoffAt ? { createdAt: { gte: historyCutoffAt } } : {}),
  };

  const [before, afterIncl] = await Promise.all([
    prisma.dmMessage.findMany({
      where: {
        ...baseWhere,
        createdAt: { ...(historyCutoffAt ? { gte: historyCutoffAt } : {}), lt: anchor.createdAt },
      },
      orderBy: { sequence: "desc" },
      take: half,
      include: messageInclude,
    }),
    prisma.dmMessage.findMany({
      where: {
        ...baseWhere,
        createdAt: { ...(historyCutoffAt ? { gte: historyCutoffAt } : {}), gte: anchor.createdAt },
      },
      orderBy: { sequence: "asc" },
      take: half + 1,
      include: messageInclude,
    }),
  ]);

  const ordered = [...before.reverse(), ...afterIncl];
  const messages = await Promise.all(ordered.map((row) => toDmMessageDTO(row, userId)));
  return {
    messages,
    hasMore: before.length === half,
    nextCursor: messages[0]?.id ?? null,
  };
}

export async function updateDmMessage(
  userId: string,
  messageId: string,
  input: UpdateDmMessageInput,
): Promise<DmMessageDTO> {
  const { message } = await requireDmMessageAccess(userId, messageId);
  await assertCanEditMessage(userId, message);

  if (message.version !== input.expectedVersion) {
    throw new AppError(409, "MESSAGE_EDIT_CONFLICT", "This message was changed on another device", {
      currentVersion: message.version,
    });
  }

  const encrypted = toEncryptedMessageFields(input.content);
  const updated = await prisma.$transaction(async (tx) => {
    await createRevisionFromMessage(message, userId, tx);
    const changed = await tx.dmMessage.updateMany({
      where: { id: messageId, version: input.expectedVersion, deletedAt: null },
      data: {
        ...encrypted,
        searchText: redactSpoilers(input.content).slice(0, 2000),
        editedAt: new Date(),
        version: { increment: 1 },
      },
    });
    if (changed.count !== 1) {
      throw new AppError(
        409,
        "MESSAGE_EDIT_CONFLICT",
        "This message was changed on another device",
      );
    }
    return tx.dmMessage.findUniqueOrThrow({
      where: { id: messageId },
      include: messageInclude,
    });
  });

  const dto = await toDmMessageDTO(updated, userId);
  emitDmMessageUpdated(updated.conversationId, dto);
  return dto;
}

export async function deleteDmMessageForEveryone(userId: string, messageId: string): Promise<void> {
  const { message } = await requireDmMessageAccess(userId, messageId);
  if (message.senderId !== userId) {
    throw new ForbiddenError("Only the sender can delete this message for everyone");
  }

  await prisma.dmMessage.update({
    where: { id: messageId },
    data: {
      deletedAt: new Date(),
      deletedForEveryone: true,
      searchText: null,
      ...toEncryptedMessageFields(""),
    },
  });

  await detachMediaFromDmMessage(messageId);

  emitDmMessageDeleted(message.conversationId, {
    messageId,
    forEveryone: true,
  });
}

export async function hideDmMessageForMe(userId: string, messageId: string): Promise<void> {
  const { message } = await requireDmMessageAccess(userId, messageId);
  await prisma.dmMessageHide.upsert({
    where: { messageId_userId: { messageId, userId } },
    create: { messageId, userId },
    update: {},
  });
  emitDmMessageDeleted(message.conversationId, {
    messageId,
    forEveryone: false,
    userId,
  });
}

export async function createSystemMessage(
  conversationId: string,
  systemKind: NonNullable<DmMessageDTO["systemKind"]>,
  content: string,
  senderId: string,
): Promise<DmMessageDTO> {
  const encrypted = toEncryptedMessageFields(content);
  const sequence = await nextSequence(conversationId);
  const created = await prisma.dmMessage.create({
    data: {
      conversationId,
      senderId,
      type: "system",
      systemKind,
      ...encrypted,
      sequence,
    },
    include: messageInclude,
  });
  await prisma.dmConversation.update({
    where: { id: conversationId },
    data: { lastMessageAt: created.createdAt, lastMessageId: created.id },
  });
  const dto = await toDmMessageDTO(created, senderId);
  const members = await prisma.dmMember.findMany({
    where: { conversationId, leftAt: null },
    select: { userId: true },
  });
  emitDmMessageCreated(
    conversationId,
    dto,
    members.map((member) => member.userId),
  );
  return dto;
}
