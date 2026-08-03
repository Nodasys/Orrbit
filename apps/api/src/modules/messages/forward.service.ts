import { type ForwardChannelMessagesInput, type MessageDTO, redactSpoilers } from "@orrbit/shared";
import { env } from "../../config/env.js";
import { BadRequestError, ForbiddenError, NotFoundError } from "../../lib/errors.js";
import { decryptMessageContent, toEncryptedMessageFields } from "../../lib/message-crypto.js";
import { requireChannelAccess } from "../../lib/permissions.js";
import { prisma } from "../../lib/prisma.js";
import { emitMessageNew } from "../../websocket/emitter.js";
import { mentionMessageSelect } from "./mention.service.js";
import { finalizeMessageDto } from "./message.service.js";

export async function forwardChannelMessages(
  userId: string,
  input: ForwardChannelMessagesInput,
): Promise<{ messages: MessageDTO[] }> {
  if (!env.CHANNEL_FORWARDING_ENABLED) {
    throw new ForbiddenError("Forwarding is disabled");
  }
  if (input.messageIds.length > env.CHANNEL_MULTI_SELECT_LIMIT) {
    throw new BadRequestError(
      `Cannot forward more than ${env.CHANNEL_MULTI_SELECT_LIMIT} messages`,
    );
  }

  const sources = [];
  let sourceWorkspaceId: string | null = null;

  for (const messageId of input.messageIds) {
    const message = await prisma.message.findFirst({
      where: { id: messageId, deletedAt: null },
      include: {
        channel: { select: { id: true, workspaceId: true } },
        mediaLinks: {
          orderBy: { sortOrder: "asc" },
          include: { mediaAttachment: true },
        },
      },
    });
    if (!message) throw new NotFoundError("Message not found");
    await requireChannelAccess(userId, message.channelId);
    if (message.type === "system") {
      throw new BadRequestError("System messages cannot be forwarded");
    }
    for (const link of message.mediaLinks) {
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
    if (!sourceWorkspaceId) sourceWorkspaceId = message.channel.workspaceId;
    else if (sourceWorkspaceId !== message.channel.workspaceId) {
      throw new BadRequestError("Cannot forward messages across workspaces");
    }
    sources.push(message);
  }

  const createdDtos: MessageDTO[] = [];

  for (const destChannelId of input.destinationChannelIds) {
    const destAccess = await requireChannelAccess(userId, destChannelId);
    if (sourceWorkspaceId && destAccess.workspaceId !== sourceWorkspaceId) {
      throw new ForbiddenError("Forward destinations must be in the same workspace");
    }

    for (const source of sources) {
      const plain = decryptMessageContent(source);
      const encrypted = toEncryptedMessageFields(plain);

      const created = await prisma.$transaction(async (tx) => {
        const row = await tx.message.create({
          data: {
            channelId: destChannelId,
            authorId: userId,
            type: "text",
            ...encrypted,
            forwardedFromMessageId: source.id,
            forwardAttribution: input.withAttribution ?? true,
          },
          select: { id: true },
        });

        for (let i = 0; i < source.mediaLinks.length; i++) {
          const link = source.mediaLinks[i]!;
          await tx.mediaMessageLink.create({
            data: {
              mediaAttachmentId: link.mediaAttachmentId,
              channelMessageId: row.id,
              sortOrder: i,
              caption: link.caption,
              isSpoiler: link.isSpoiler,
            },
          });
          await tx.mediaAttachment.update({
            where: { id: link.mediaAttachmentId },
            data: {
              channelId: destChannelId,
              referenceCount: { increment: 1 },
            },
          });
        }

        return tx.message.findUniqueOrThrow({
          where: { id: row.id },
          select: mentionMessageSelect,
        });
      });

      const dto = await finalizeMessageDto(userId, destAccess.workspaceId, created);
      emitMessageNew(destChannelId, dto);
      createdDtos.push(dto);
      void import("../notifications/notification.service.js")
        .then(({ notifyMessageRecipients }) =>
          notifyMessageRecipients({
            authorId: userId,
            workspaceId: destAccess.workspaceId,
            channelId: destChannelId,
            messageId: created.id,
            content:
              redactSpoilers(plain) ||
              (dto.attachments.length > 0
                ? `Forwarded ${dto.attachments.length} attachment(s)`
                : "Forwarded a message"),
            mentionedUserIds: [],
            replyToAuthorId: null,
            parentId: null,
          }),
        )
        .catch(() => undefined);
    }
  }

  if (createdDtos.length === 0) throw new NotFoundError("Nothing to forward");
  return { messages: createdDtos };
}
