import type { ReactionSummaryDTO } from "@orrbit/shared";
import { normalizeReactionEmoji } from "@orrbit/shared";
import { BadRequestError, NotFoundError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { requireChannelAccess } from "../../lib/permissions.js";
import { emitReactionUpdated } from "../../websocket/emitter.js";
import { buildReactionSummaries } from "./reaction-summary.js";
import { recordEmojiUsage } from "./emoji-usage.service.js";

export async function toggleMessageReaction(
  userId: string,
  messageId: string,
  emojiInput: string,
): Promise<{ reactions: ReactionSummaryDTO[] }> {
  const normalized = normalizeReactionEmoji(emojiInput);
  if (!normalized) throw new BadRequestError("Invalid emoji");

  const message = await prisma.message.findFirst({
    where: { id: messageId, deletedAt: null },
    select: { id: true, channelId: true, parentId: true },
  });
  if (!message) throw new NotFoundError("Message not found");

  await requireChannelAccess(userId, message.channelId);

  const existing = await prisma.messageReaction.findUnique({
    where: {
      messageId_userId_emojiUnified: {
        messageId,
        userId,
        emojiUnified: normalized.emojiUnified,
      },
    },
  });

  if (existing) {
    await prisma.messageReaction.delete({ where: { id: existing.id } });
  } else {
    await prisma.messageReaction.create({
      data: {
        messageId,
        userId,
        emoji: normalized.emoji,
        emojiUnified: normalized.emojiUnified,
      },
    });
    await recordEmojiUsage(userId, normalized.emoji, normalized.emojiUnified);
  }

  const reactions = await buildReactionSummaries(messageId, userId);
  emitReactionUpdated({
    messageId,
    channelId: message.channelId,
    threadRootMessageId: message.parentId,
    reactions,
  });

  return { reactions };
}

export async function listMessageReactions(
  userId: string,
  messageId: string,
): Promise<{ reactions: ReactionSummaryDTO[] }> {
  const message = await prisma.message.findFirst({
    where: { id: messageId, deletedAt: null },
    select: { id: true, channelId: true },
  });
  if (!message) throw new NotFoundError("Message not found");
  await requireChannelAccess(userId, message.channelId);
  const reactions = await buildReactionSummaries(messageId, userId);
  return { reactions };
}
