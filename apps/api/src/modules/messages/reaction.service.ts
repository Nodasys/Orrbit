import type { ReactionSummaryDTO } from "@orrbit/shared";
import { normalizeReactionEmoji } from "@orrbit/shared";
import { BadRequestError, NotFoundError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { requireChannelAccess, requireChannelPermission } from "../../lib/permissions.js";
import { buildReactionSummaries } from "./reaction-summary.js";
import { recordEmojiUsage } from "./emoji-usage.service.js";
import { WORKSPACE_PERMISSIONS } from "@orrbit/shared";
import { appendSyncEvent, dispatchSyncEvent } from "../sync/sync.service.js";

export async function toggleMessageReaction(
  userId: string,
  messageId: string,
  emojiInput: string,
  desiredActive?: boolean,
): Promise<{ reactions: ReactionSummaryDTO[] }> {
  const normalized = normalizeReactionEmoji(emojiInput);
  if (!normalized) throw new BadRequestError("Invalid emoji");

  const message = await prisma.message.findFirst({
    where: { id: messageId, deletedAt: null },
    select: { id: true, channelId: true, parentId: true },
  });
  if (!message) throw new NotFoundError("Message not found");

  const access = await requireChannelPermission(
    userId,
    message.channelId,
    WORKSPACE_PERMISSIONS.SEND_MESSAGES,
  );

  const existing = await prisma.messageReaction.findUnique({
    where: {
      messageId_userId_emojiUnified: {
        messageId,
        userId,
        emojiUnified: normalized.emojiUnified,
      },
    },
  });

  const active = desiredActive ?? !existing;
  const eventId = await prisma.$transaction(async (tx) => {
    if (active) {
      await tx.messageReaction.upsert({
        where: {
          messageId_userId_emojiUnified: {
            messageId,
            userId,
            emojiUnified: normalized.emojiUnified,
          },
        },
        create: {
          messageId,
          userId,
          emoji: normalized.emoji,
          emojiUnified: normalized.emojiUnified,
        },
        update: {},
      });
    } else {
      await tx.messageReaction.deleteMany({
        where: { messageId, userId, emojiUnified: normalized.emojiUnified },
      });
    }
    return (
      await appendSyncEvent(tx, {
        scopeKind: "workspace",
        scopeId: access.workspaceId,
        workspaceId: access.workspaceId,
        type: active ? "reaction.added" : "reaction.removed",
        entityType: "message",
        entityId: messageId,
        actorId: userId,
        payload: {
          channelId: message.channelId,
          emojiUnified: normalized.emojiUnified,
          active,
        },
      })
    ).id;
  });
  if (active && !existing) {
    await recordEmojiUsage(userId, normalized.emoji, normalized.emojiUnified);
  }

  const reactions = await buildReactionSummaries(messageId, userId);
  await dispatchSyncEvent(eventId);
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
