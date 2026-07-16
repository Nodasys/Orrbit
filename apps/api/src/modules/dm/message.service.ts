import {
  type CreateDmMessageInput,
  type DmMessageDTO,
  type DmMessagePageDTO,
  type ListDmMessagesQuery,
  type UpdateDmMessageInput,
} from "@orrbit/shared";
import { prisma } from "../../lib/prisma.js";
import { toEncryptedMessageFields } from "../../lib/message-crypto.js";
import { BadRequestError, ForbiddenError, NotFoundError } from "../../lib/errors.js";
import { redis } from "../../lib/redis.js";
import { requireActiveDmMember, requireDmMessageAccess } from "./dm-access.js";
import { toDmMessageDTO } from "./dm-mapper.js";
import {
  emitDmMessageCreated,
  emitDmMessageDeleted,
  emitDmMessageUpdated,
} from "./dm-emitter.js";
import { notifyDmRecipients } from "./dm-notification.service.js";
import { bumpDmUnread, markDmDelivered } from "./read.service.js";
import { MEDIA_LIMITS } from "@orrbit/shared";
import { detachMediaFromDmMessage } from "../media/cleanup.service.js";

const IDEMPOTENCY_TTL = 86_400;

function idemKey(userId: string, conversationId: string, clientMessageId: string): string {
  return `idempotency:dm:${userId}:${conversationId}:${clientMessageId}`;
}

const messageInclude = {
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
    orderBy: { sortOrder: "asc" },
    include: { mediaAttachment: true },
  },
} as const;

async function nextSequence(conversationId: string): Promise<bigint> {
  const last = await prisma.dmMessage.findFirst({
    where: { conversationId },
    orderBy: { sequence: "desc" },
    select: { sequence: true },
  });
  return (last?.sequence ?? 0n) + 1n;
}

export async function createDmMessage(
  userId: string,
  conversationId: string,
  input: CreateDmMessageInput,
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

  // Recipient of a pending request cannot send until accept.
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

  const cachedId = await redis.get(idemKey(userId, conversationId, input.clientMessageId));
  if (cachedId) {
    const existing = await prisma.dmMessage.findUnique({
      where: { id: cachedId },
      include: messageInclude,
    });
    if (existing) return toDmMessageDTO(existing, userId);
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
    await redis.set(
      idemKey(userId, conversationId, input.clientMessageId),
      byUnique.id,
      "EX",
      IDEMPOTENCY_TTL,
    );
    return toDmMessageDTO(byUnique, userId);
  }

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
        OR: [{ dmConversationId: conversationId }, { dmConversationId: null }],
      },
    });
    if (attachments.length !== attachmentIds.length) {
      throw new BadRequestError("One or more attachments are invalid");
    }
    for (const attachment of attachments) {
      if (attachment.status === "failed" || attachment.status === "cancelled") {
        throw new BadRequestError("Cannot send a failed attachment");
      }
    }
  }

  const content = input.content.trim();
  const encrypted = toEncryptedMessageFields(content);
  const sequence = await nextSequence(conversationId);

  const created = await prisma.$transaction(async (tx) => {
    const message = await tx.dmMessage.create({
      data: {
        conversationId,
        senderId: userId,
        type: "text",
        ...encrypted,
        searchText: content.slice(0, 2000) || null,
        replyToMessageId: input.replyToMessageId ?? null,
        clientMessageId: input.clientMessageId,
        sequence,
      },
      include: messageInclude,
    });

    for (let i = 0; i < attachmentIds.length; i++) {
      const mediaAttachmentId = attachmentIds[i]!;
      await tx.mediaMessageLink.create({
        data: {
          mediaAttachmentId,
          dmMessageId: message.id,
          sortOrder: i,
          caption: input.captions?.[i] ?? null,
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

    await tx.dmConversation.update({
      where: { id: conversationId },
      data: {
        lastMessageAt: message.createdAt,
        lastMessageId: message.id,
      },
    });

    // Clear draft after successful send
    await tx.dmDraft.deleteMany({
      where: { userId, conversationId },
    });

    // Ensure outbound request exists for first message to non-accepted peer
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

  await redis.set(
    idemKey(userId, conversationId, input.clientMessageId),
    created.id,
    "EX",
    IDEMPOTENCY_TTL,
  );

  const dto = await toDmMessageDTO(created, userId);
  emitDmMessageCreated(conversationId, dto);

  // Broadcast personalized DTOs / unread after commit
  await bumpDmUnread(conversationId, userId, created.id);
  await markDmDelivered(created.id, conversationId, userId);
  const notifyText =
    content ||
    (dto.attachments.length > 0 ? `Sent ${dto.attachments.length} attachment(s)` : "");
  await notifyDmRecipients(conversationId, created.id, userId, notifyText);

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

  const where: {
    conversationId: string;
    id?: { notIn: string[] };
    createdAt?: { lt?: Date; gt?: Date };
    OR?: Array<{ createdAt: { gte: Date } } | { createdAt: { lt: Date } }>;
  } = {
    conversationId,
  };

  if (hiddenIds.size) {
    where.id = { notIn: [...hiddenIds] };
  }

  if (member.historyCutoffAt) {
    where.createdAt = { ...(where.createdAt ?? {}), gte: member.historyCutoffAt } as {
      lt?: Date;
      gt?: Date;
      gte?: Date;
    };
  }

  if (query.before) {
    const cursor = await prisma.dmMessage.findUnique({
      where: { id: query.before },
      select: { createdAt: true, sequence: true },
    });
    if (cursor) {
      where.createdAt = { ...(where.createdAt as object), lt: cursor.createdAt } as {
        lt: Date;
        gte?: Date;
      };
    }
  }

  if (query.after) {
    const cursor = await prisma.dmMessage.findUnique({
      where: { id: query.after },
      select: { createdAt: true },
    });
    if (cursor) {
      where.createdAt = { ...(where.createdAt as object), gt: cursor.createdAt } as {
        gt: Date;
        gte?: Date;
      };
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
    nextCursor: page.length
      ? query.after
        ? page[page.length - 1]!.id
        : page[page.length - 1]!.id
      : null,
  };
}

export async function updateDmMessage(
  userId: string,
  messageId: string,
  input: UpdateDmMessageInput,
): Promise<DmMessageDTO> {
  const { message } = await requireDmMessageAccess(userId, messageId);
  if (message.senderId !== userId) {
    throw new ForbiddenError("Only the sender can edit this message");
  }
  if (message.type !== "text") {
    throw new BadRequestError("System messages cannot be edited");
  }
  if (message.deletedAt || message.deletedForEveryone) {
    throw new BadRequestError("Deleted messages cannot be edited");
  }

  const encrypted = toEncryptedMessageFields(input.content);
  const updated = await prisma.dmMessage.update({
    where: { id: messageId },
    data: {
      ...encrypted,
      searchText: input.content.slice(0, 2000),
      editedAt: new Date(),
    },
    include: messageInclude,
  });

  const dto = await toDmMessageDTO(updated, userId);
  emitDmMessageUpdated(updated.conversationId, dto);
  return dto;
}

export async function deleteDmMessageForEveryone(
  userId: string,
  messageId: string,
): Promise<void> {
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
  emitDmMessageCreated(conversationId, dto);
  return dto;
}
