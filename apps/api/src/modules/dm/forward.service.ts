import {
  type DmMessageDTO,
  type ForwardDmMessagesInput,
  previewText,
  redactSpoilers,
} from "@orrbit/shared";
import { env } from "../../config/env.js";
import { BadRequestError, ForbiddenError, NotFoundError } from "../../lib/errors.js";
import { decryptMessageContent, toEncryptedMessageFields } from "../../lib/message-crypto.js";
import { prisma } from "../../lib/prisma.js";
import { requireActiveDmMember, requireDmMessageAccess } from "./dm-access.js";
import { emitDmMessageCreated } from "./dm-emitter.js";
import { toDmMessageDTO } from "./dm-mapper.js";
import { notifyDmRecipients } from "./dm-notification.service.js";
import { bumpDmUnread, markDmDelivered } from "./read.service.js";

async function nextSequence(conversationId: string): Promise<bigint> {
  const last = await prisma.dmMessage.findFirst({
    where: { conversationId },
    orderBy: { sequence: "desc" },
    select: { sequence: true },
  });
  return (last?.sequence ?? 0n) + 1n;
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
  reactions: { select: { emoji: true, emojiUnified: true, userId: true } },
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
  _count: { select: { revisions: true } },
} as const;

export async function forwardDmMessages(
  userId: string,
  input: ForwardDmMessagesInput,
): Promise<{ messages: DmMessageDTO[] }> {
  if (!env.DM_FORWARDING_ENABLED) {
    throw new ForbiddenError("Forwarding is disabled");
  }
  if (input.messageIds.length > env.DM_MULTI_SELECT_LIMIT) {
    throw new BadRequestError(`Cannot forward more than ${env.DM_MULTI_SELECT_LIMIT} messages`);
  }

  const sources = [];
  for (const messageId of input.messageIds) {
    const { message } = await requireDmMessageAccess(userId, messageId);
    if (message.type !== "text") {
      throw new BadRequestError("System messages cannot be forwarded");
    }
    if (message.deletedAt || message.deletedForEveryone) {
      throw new BadRequestError("Deleted messages cannot be forwarded");
    }
    const links = await prisma.mediaMessageLink.findMany({
      where: { dmMessageId: messageId },
      include: { mediaAttachment: true },
      orderBy: { sortOrder: "asc" },
    });
    for (const link of links) {
      const att = link.mediaAttachment;
      if (
        att.deletedAt ||
        att.retentionState !== "active" ||
        !["clean", "unavailable"].includes(att.scanStatus) ||
        !["ready", "queued", "processing"].includes(att.status)
      ) {
        throw new BadRequestError("Cannot forward messages with unavailable attachments");
      }
    }
    sources.push({ message, links });
  }

  const createdDtos: DmMessageDTO[] = [];

  for (const destId of input.destinationConversationIds) {
    await requireActiveDmMember(userId, destId);
    const members = await prisma.dmMember.findMany({
      where: { conversationId: destId, leftAt: null },
      select: { userId: true },
    });

    for (const { message, links } of sources) {
      const plain = decryptMessageContent(message);
      const encrypted = toEncryptedMessageFields(plain);
      const sequence = await nextSequence(destId);
      const clientMessageId = `fwd-${crypto.randomUUID()}`;

      const created = await prisma.$transaction(async (tx) => {
        const row = await tx.dmMessage.create({
          data: {
            conversationId: destId,
            senderId: userId,
            type: "text",
            ...encrypted,
            searchText: redactSpoilers(plain).slice(0, 2000) || null,
            forwardedFromMessageId: message.id,
            forwardAttribution: input.withAttribution ?? true,
            clientMessageId,
            sequence,
          },
        });

        for (let i = 0; i < links.length; i++) {
          const link = links[i]!;
          await tx.mediaMessageLink.create({
            data: {
              mediaAttachmentId: link.mediaAttachmentId,
              dmMessageId: row.id,
              sortOrder: i,
              caption: link.caption,
              isSpoiler: link.isSpoiler,
            },
          });
          await tx.mediaAttachment.update({
            where: { id: link.mediaAttachmentId },
            data: {
              dmConversationId: destId,
              referenceCount: { increment: 1 },
            },
          });
        }

        await tx.dmConversation.update({
          where: { id: destId },
          data: { lastMessageAt: row.createdAt, lastMessageId: row.id },
        });

        return tx.dmMessage.findUniqueOrThrow({
          where: { id: row.id },
          include: messageInclude,
        });
      });

      const dto = await toDmMessageDTO(created, userId);
      emitDmMessageCreated(
        destId,
        dto,
        members.map((member) => member.userId),
      );
      await bumpDmUnread(destId, userId, created.id);
      await markDmDelivered(created.id, destId, userId);
      const notifyText =
        plain ||
        (dto.attachments.length > 0
          ? `Forwarded ${dto.attachments.length} attachment(s)`
          : "Forwarded a message");
      await notifyDmRecipients(destId, created.id, userId, previewText(notifyText));
      createdDtos.push(dto);
    }
  }

  if (createdDtos.length === 0) throw new NotFoundError("Nothing to forward");
  return { messages: createdDtos };
}
