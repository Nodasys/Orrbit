import { type DmMessageDTO, normalizeReactionEmoji } from "@orrbit/shared";
import { BadRequestError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { requireDmMessageAccess } from "./dm-access.js";
import { emitDmReactionUpdated } from "./dm-emitter.js";
import { mapDmReactions } from "./dm-mapper.js";

export async function toggleDmReaction(
  userId: string,
  messageId: string,
  emoji: string,
): Promise<DmMessageDTO["reactions"]> {
  const { message } = await requireDmMessageAccess(userId, messageId);
  if (message.deletedAt || message.deletedForEveryone) {
    throw new BadRequestError("Cannot react to a deleted message");
  }

  const normalized = normalizeReactionEmoji(emoji);
  if (!normalized) throw new BadRequestError("Invalid emoji");

  const existing = await prisma.dmMessageReaction.findUnique({
    where: {
      messageId_userId_emojiUnified: {
        messageId,
        userId,
        emojiUnified: normalized.emojiUnified,
      },
    },
  });

  if (existing) {
    await prisma.dmMessageReaction.delete({ where: { id: existing.id } });
  } else {
    await prisma.dmMessageReaction.create({
      data: {
        messageId,
        userId,
        emoji: normalized.emoji,
        emojiUnified: normalized.emojiUnified,
      },
    });
  }

  const reactions = await prisma.dmMessageReaction.findMany({
    where: { messageId },
    select: { emoji: true, emojiUnified: true, userId: true },
  });
  const mapped = mapDmReactions(reactions, userId);
  emitDmReactionUpdated(message.conversationId, { messageId, reactions: mapped });
  return mapped;
}
