import { prisma } from "../../lib/prisma.js";
import { ForbiddenError, NotFoundError } from "../../lib/errors.js";

export async function requireActiveDmMember(userId: string, conversationId: string) {
  const member = await prisma.dmMember.findUnique({
    where: { conversationId_userId: { conversationId, userId } },
    include: {
      conversation: true,
    },
  });
  if (!member || member.leftAt) {
    throw new ForbiddenError("You are not a member of this conversation");
  }
  return member;
}

export async function requireDmMessageAccess(userId: string, messageId: string) {
  const message = await prisma.dmMessage.findUnique({
    where: { id: messageId },
    include: { conversation: true },
  });
  if (!message) throw new NotFoundError("Message not found");
  const member = await requireActiveDmMember(userId, message.conversationId);

  if (member.historyCutoffAt && message.createdAt < member.historyCutoffAt) {
    throw new ForbiddenError("Message is outside your history visibility");
  }

  const hidden = await prisma.dmMessageHide.findUnique({
    where: { messageId_userId: { messageId, userId } },
    select: { id: true },
  });

  return { message, member, hidden: Boolean(hidden) };
}

export async function assertNotBlocked(userA: string, userB: string): Promise<void> {
  const block = await prisma.userBlock.findFirst({
    where: {
      OR: [
        { blockerId: userA, blockedId: userB },
        { blockerId: userB, blockedId: userA },
      ],
    },
    select: { blockerId: true },
  });
  if (block) {
    throw new ForbiddenError("Messaging is blocked between these users");
  }
}

export async function getBlockState(viewerId: string, peerId: string) {
  const [blockedByMe, blockedMe] = await Promise.all([
    prisma.userBlock.findUnique({
      where: { blockerId_blockedId: { blockerId: viewerId, blockedId: peerId } },
      select: { id: true },
    }),
    prisma.userBlock.findUnique({
      where: { blockerId_blockedId: { blockerId: peerId, blockedId: viewerId } },
      select: { id: true },
    }),
  ]);
  return { blockedByMe: Boolean(blockedByMe), blockedMe: Boolean(blockedMe) };
}

/** Instance/workspace admins never gain DM access via role — membership only. */
export function denyAdminBypass(): void {
  // Explicit no-op documenting the security invariant.
}
