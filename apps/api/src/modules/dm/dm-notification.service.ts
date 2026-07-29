import { NOTIFICATION_TYPES, redactSpoilers } from "@orrbit/shared";
import { prisma } from "../../lib/prisma.js";
import { createNotification } from "../notifications/notification.service.js";

export async function notifyDmRecipients(
  conversationId: string,
  messageId: string,
  senderId: string,
  preview: string,
  meta?: { threadRootId?: string },
): Promise<void> {
  const conversation = await prisma.dmConversation.findUnique({
    where: { id: conversationId },
    include: {
      members: { where: { leftAt: null } },
      requests: { where: { status: "PENDING" }, take: 1 },
    },
  });
  if (!conversation) return;

  const sender = await prisma.user.findUnique({
    where: { id: senderId },
    select: { displayName: true, username: true },
  });
  const actorName = sender?.displayName || sender?.username || "Someone";
  const truncated = redactSpoilers(preview).slice(0, 180);
  const isE2ee = conversation.securityMode === "END_TO_END_ENCRYPTED";

  for (const member of conversation.members) {
    if (member.userId === senderId) continue;

    const muted =
      member.notificationMode === "muted" &&
      (!member.mutedUntil || member.mutedUntil > new Date());
    if (muted) continue;

    const isRequestRecipient =
      conversation.type === "DIRECT" &&
      !member.acceptedAt &&
      conversation.requests.some((r) => r.toUserId === member.userId);

    if (isRequestRecipient) {
      await createNotification({
        userId: member.userId,
        type: NOTIFICATION_TYPES.DM_MESSAGE_REQUEST,
        actorUserId: senderId,
        messageId,
        preview: isE2ee ? null : truncated,
        conversationSecurityMode: conversation.securityMode,
        deduplicationKey: `dm-request:${conversationId}`,
        metadata: {
          dmConversationId: conversationId,
          messageId,
          ...(meta?.threadRootId ? { threadRootId: meta.threadRootId } : {}),
        },
      });
      continue;
    }

    if (!member.acceptedAt && conversation.type === "DIRECT") continue;

    if (meta?.threadRootId) {
      const follower = await prisma.dmThreadFollower.findUnique({
        where: {
          userId_rootMessageId: {
            userId: member.userId,
            rootMessageId: meta.threadRootId,
          },
        },
      });
      if (!follower || follower.mutedAt) continue;
    }

    await createNotification({
      userId: member.userId,
      type: NOTIFICATION_TYPES.DIRECT_MESSAGE,
      actorUserId: senderId,
      messageId,
      preview:
        isE2ee
          ? null
          : member.notificationMode === "hide_preview"
          ? "New private message"
          : `${actorName}: ${truncated}`,
      conversationSecurityMode: conversation.securityMode,
      deduplicationKey: `dm:${conversationId}:${messageId}`,
      metadata: {
        dmConversationId: conversationId,
        messageId,
        ...(meta?.threadRootId ? { threadRootId: meta.threadRootId } : {}),
      },
    });
  }
}
