import { NOTIFICATION_TYPES } from "@orrbit/shared";
import { prisma } from "../../lib/prisma.js";
import { createNotification } from "../notifications/notification.service.js";

export async function notifyDmRecipients(
  conversationId: string,
  messageId: string,
  senderId: string,
  preview: string,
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
  const truncated = preview.slice(0, 180);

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
        preview: truncated,
        deduplicationKey: `dm-request:${conversationId}`,
        metadata: {
          dmConversationId: conversationId,
          messageId,
        },
      });
      continue;
    }

    if (!member.acceptedAt && conversation.type === "DIRECT") continue;

    await createNotification({
      userId: member.userId,
      type: NOTIFICATION_TYPES.DIRECT_MESSAGE,
      actorUserId: senderId,
      messageId,
      preview:
        member.notificationMode === "hide_preview"
          ? "New private message"
          : `${actorName}: ${truncated}`,
      deduplicationKey: `dm:${conversationId}:${messageId}`,
      metadata: {
        dmConversationId: conversationId,
        messageId,
      },
    });
  }
}
