import {
  type CreateGroupConversationInput,
  DM_LIMITS,
  type DmConversationDetailDTO,
  type DmConversationPageDTO,
  directParticipantKey,
  type ListDmConversationsQuery,
  type ResolveDirectConversationInput,
} from "@orrbit/shared";
import { Prisma } from "@prisma/client";
import { BadRequestError, ForbiddenError, NotFoundError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { assertNotBlocked, getBlockState, requireActiveDmMember } from "./dm-access.js";
import { emitDmConversationCreated, emitDmConversationUpdated } from "./dm-emitter.js";
import {
  loadNicknames,
  previewFromEncrypted,
  toConversationListItem,
  toDmUserSummary,
} from "./dm-mapper.js";
import { canMessageDirectly, canSeePresence, listSharedWorkspaces } from "./privacy.resolver.js";
import * as redisPresence from "../../websocket/presence.js";

const userSelect = {
  id: true,
  username: true,
  displayName: true,
  avatarUrl: true,
  customStatus: true,
  presenceStatus: true,
} as const;

export async function resolveOrCreateDirect(
  userId: string,
  input: ResolveDirectConversationInput,
): Promise<DmConversationDetailDTO> {
  if (input.userId === userId) {
    throw new BadRequestError("Cannot start a conversation with yourself");
  }

  const peer = await prisma.user.findFirst({
    where: {
      id: input.userId,
      accountState: "active",
      deletedAt: null,
      disabledAt: null,
    },
    select: userSelect,
  });
  if (!peer) throw new NotFoundError("User not found");

  await assertNotBlocked(userId, peer.id);
  const eligibility = await canMessageDirectly(userId, peer.id);
  if (!eligibility.allowed) {
    throw new ForbiddenError("You cannot message this user");
  }

  const participantKey = directParticipantKey(userId, peer.id);
  const existing = await prisma.dmConversation.findUnique({
    where: {
      participantKey_securityMode: {
        participantKey,
        securityMode: "SERVER_ENCRYPTED",
      },
    },
    select: { id: true },
  });
  if (existing) {
    return getConversation(userId, existing.id);
  }

  try {
    const created = await prisma.$transaction(async (tx) => {
      const conversation = await tx.dmConversation.create({
        data: {
          type: "DIRECT",
          securityMode: "SERVER_ENCRYPTED",
          participantKey,
          historyVisibility: "ALL",
        },
      });

      const now = new Date();
      // Sender is accepted immediately; recipient accepts on request accept (or immediately if no request).
      await tx.dmMember.createMany({
        data: [
          {
            conversationId: conversation.id,
            userId,
            role: "MEMBER",
            acceptedAt: now,
          },
          {
            conversationId: conversation.id,
            userId: peer.id,
            role: "MEMBER",
            acceptedAt: eligibility.requiresRequest ? null : now,
          },
        ],
      });

      if (eligibility.requiresRequest) {
        await tx.dmMessageRequest.create({
          data: {
            conversationId: conversation.id,
            fromUserId: userId,
            toUserId: peer.id,
            status: "PENDING",
          },
        });
      }

      return conversation;
    });

    const detail = await getConversation(userId, created.id);
    emitDmConversationCreated(userId, detail);
    emitDmConversationCreated(peer.id, detail);
    return detail;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const raced = await prisma.dmConversation.findUnique({
        where: {
          participantKey_securityMode: {
            participantKey,
            securityMode: "SERVER_ENCRYPTED",
          },
        },
        select: { id: true },
      });
      if (raced) return getConversation(userId, raced.id);
    }
    throw error;
  }
}

export async function createGroupConversation(
  userId: string,
  input: CreateGroupConversationInput,
): Promise<DmConversationDetailDTO> {
  const uniqueMemberIds = [...new Set(input.memberIds.filter((id) => id !== userId))];
  if (uniqueMemberIds.length === 0) {
    throw new BadRequestError("Select at least one other member");
  }
  if (uniqueMemberIds.length + 1 > DM_LIMITS.GROUP_MAX_MEMBERS) {
    throw new BadRequestError(`Groups are limited to ${DM_LIMITS.GROUP_MAX_MEMBERS} members`);
  }

  for (const memberId of uniqueMemberIds) {
    await assertNotBlocked(userId, memberId);
    const eligibility = await canMessageDirectly(userId, memberId);
    if (!eligibility.allowed) {
      throw new ForbiddenError("This person cannot currently be added");
    }
  }

  const users = await prisma.user.findMany({
    where: { id: { in: uniqueMemberIds }, deletedAt: null, disabledAt: null },
    select: { id: true, displayName: true, username: true },
  });
  if (users.length !== uniqueMemberIds.length) {
    throw new NotFoundError("One or more users were not found");
  }

  const customName = input.name?.trim() || null;

  const now = new Date();
  const conversation = await prisma.$transaction(async (tx) => {
    const created = await tx.dmConversation.create({
      data: {
        type: "GROUP",
        securityMode: "SERVER_ENCRYPTED",
        name: customName,
        ownerId: userId,
        historyVisibility: input.historyVisibility ?? "FROM_JOIN",
      },
    });

    await tx.dmMember.create({
      data: {
        conversationId: created.id,
        userId,
        role: "OWNER",
        acceptedAt: now,
      },
    });

    await tx.dmMember.createMany({
      data: uniqueMemberIds.map((memberId) => ({
        conversationId: created.id,
        userId: memberId,
        role: "MEMBER" as const,
        acceptedAt: now,
        historyCutoffAt: (input.historyVisibility ?? "FROM_JOIN") === "FROM_JOIN" ? now : null,
      })),
    });

    return created;
  });

  const detail = await getConversation(userId, conversation.id);
  for (const memberId of [userId, ...uniqueMemberIds]) {
    emitDmConversationCreated(memberId, await getConversation(memberId, conversation.id));
  }
  return detail;
}

async function mapMembershipToListItem(
  viewerId: string,
  membership: {
    conversationId: string;
    unreadCount: number;
    importantUnreadCount: number;
    mutedUntil: Date | null;
    pinnedAt: Date | null;
    archivedAt: Date | null;
    notificationMode: DmConversationDetailDTO["notificationMode"];
    acceptedAt: Date | null;
    conversation: {
      id: string;
      type: "DIRECT" | "GROUP";
      securityMode: "SERVER_ENCRYPTED" | "END_TO_END_ENCRYPTED";
      name: string | null;
      iconUrl: string | null;
      lastMessageAt: Date | null;
      lastMessageId: string | null;
      updatedAt: Date;
      members: Array<{
        userId: string;
        leftAt: Date | null;
        user: {
          id: string;
          username: string;
          displayName: string | null;
          avatarUrl: string | null;
          customStatus: string | null;
          presenceStatus: string;
        };
      }>;
      messages: Array<{
        id: string;
        senderId: string;
        createdAt: Date;
        deletedAt: Date | null;
        deletedForEveryone: boolean;
        encryptedContent: string;
        contentIv: string;
        contentAuthTag: string;
        encryptionKeyVersion: number;
        type: string;
      }>;
      requests: Array<{ status: "PENDING" | "ACCEPTED" | "DECLINED" | "BLOCKED" }>;
    };
  },
  draftContent: string | null,
  nickname: string | null,
  showPeerPresence: boolean,
) {
  const activeMembers = membership.conversation.members.filter((m) => !m.leftAt);
  const peerMember =
    membership.conversation.type === "DIRECT"
      ? activeMembers.find((m) => m.userId !== viewerId)
      : null;

  const last = membership.conversation.messages[0] ?? null;
  const pendingRequest = membership.conversation.requests[0] ?? null;
  const isRequest =
    membership.conversation.type === "DIRECT" &&
    !membership.acceptedAt &&
    pendingRequest?.status === "PENDING";

  return toConversationListItem({
    id: membership.conversation.id,
    type: membership.conversation.type,
    securityMode: membership.conversation.securityMode,
    name: membership.conversation.name,
    iconUrl: membership.conversation.iconUrl,
    peer: peerMember
      ? toDmUserSummary(
          peerMember.user,
          nickname,
          showPeerPresence,
          showPeerPresence ? await redisPresence.getDisplayStatus(peerMember.user.id) : null,
        )
      : null,
    memberPreviews:
      membership.conversation.type === "GROUP"
        ? activeMembers
            .filter((m) => m.userId !== viewerId)
            .slice(0, 4)
            .map((m) => toDmUserSummary(m.user, null, false, null))
        : [],
    memberCount: activeMembers.length,
    lastMessage: last
      ? {
          id: last.id,
          content: previewFromEncrypted(last),
          senderId: last.senderId,
          createdAt: last.createdAt.toISOString(),
          isDraft: false,
        }
      : draftContent
        ? {
            id: "draft",
            content: draftContent,
            senderId: viewerId,
            createdAt: new Date().toISOString(),
            isDraft: true,
          }
        : null,
    draftPreview: draftContent ? `Draft — ${draftContent.slice(0, 80)}` : null,
    unreadCount: membership.unreadCount,
    importantUnreadCount: membership.importantUnreadCount,
    mutedUntil: membership.mutedUntil,
    pinnedAt: membership.pinnedAt,
    archivedAt: membership.archivedAt,
    notificationMode: membership.notificationMode,
    isRequest,
    requestStatus: pendingRequest?.status ?? null,
    lastMessageAt: membership.conversation.lastMessageAt,
    updatedAt: membership.conversation.updatedAt,
  });
}

export async function listConversations(
  userId: string,
  query: ListDmConversationsQuery,
): Promise<DmConversationPageDTO> {
  const where: Prisma.DmMemberWhereInput = {
    userId,
    leftAt: null,
  };

  if (query.filter === "archived") {
    where.archivedAt = { not: null };
  } else {
    where.archivedAt = null;
  }

  if (query.filter === "unread") {
    where.unreadCount = { gt: 0 };
    where.acceptedAt = { not: null };
  } else if (query.filter === "requests") {
    where.acceptedAt = null;
    where.conversation = {
      type: "DIRECT",
      requests: { some: { toUserId: userId, status: "PENDING" } },
    };
  } else if (query.filter === "groups") {
    where.conversation = { type: "GROUP" };
    where.acceptedAt = { not: null };
  } else if (query.filter === "all") {
    where.OR = [
      { acceptedAt: { not: null } },
      {
        acceptedAt: null,
        // Keep own outbound pending conversations visible to the sender
        conversation: { members: { some: { userId, acceptedAt: { not: null } } } },
      },
    ];
  }

  const memberships = await prisma.dmMember.findMany({
    where,
    take: query.limit + 1,
    orderBy: [
      { pinnedAt: { sort: "desc", nulls: "last" } },
      { conversation: { lastMessageAt: { sort: "desc", nulls: "last" } } },
      { updatedAt: "desc" },
    ],
    include: {
      conversation: {
        include: {
          members: {
            where: { leftAt: null },
            include: { user: { select: userSelect } },
          },
          messages: {
            where: { deletedForEveryone: false },
            orderBy: { sequence: "desc" },
            take: 1,
          },
          requests: {
            where: { status: "PENDING" },
            orderBy: { createdAt: "desc" },
            take: 1,
          },
        },
      },
    },
  });

  const page = memberships.slice(0, query.limit);
  const drafts = await prisma.dmDraft.findMany({
    where: {
      userId,
      conversationId: { in: page.map((m) => m.conversationId) },
    },
    select: { conversationId: true, content: true },
  });
  const draftMap = new Map(drafts.map((d) => [d.conversationId, d.content]));

  const peerIds = page
    .map((m) => m.conversation.members.find((mem) => mem.userId !== userId)?.userId)
    .filter((id): id is string => Boolean(id));
  const nicknames = await loadNicknames(userId, peerIds);

  const conversations = await Promise.all(
    page.map(async (membership) => {
      const peerId = membership.conversation.members.find((m) => m.userId !== userId)?.userId;
      return mapMembershipToListItem(
        userId,
        membership,
        draftMap.get(membership.conversationId) ?? null,
        peerId ? (nicknames.get(peerId) ?? null) : null,
        peerId ? await canSeePresence(userId, peerId) : false,
      );
    }),
  );

  return {
    conversations,
    hasMore: memberships.length > query.limit,
    nextCursor: page.length ? page[page.length - 1]!.conversationId : null,
  };
}

export async function getConversation(
  userId: string,
  conversationId: string,
): Promise<DmConversationDetailDTO> {
  const membership = await requireActiveDmMember(userId, conversationId);
  const conversation = await prisma.dmConversation.findUnique({
    where: { id: conversationId },
    include: {
      members: {
        where: { leftAt: null },
        include: { user: { select: userSelect } },
      },
      messages: {
        where: { deletedForEveryone: false },
        orderBy: { sequence: "desc" },
        take: 1,
      },
      requests: {
        where: { status: "PENDING" },
        orderBy: { createdAt: "desc" },
        take: 1,
      },
    },
  });
  if (!conversation) throw new NotFoundError("Conversation not found");

  const draft = await prisma.dmDraft.findUnique({
    where: { userId_conversationId: { userId, conversationId } },
    select: { content: true },
  });

  const peer = conversation.members.find((m) => m.userId !== userId);
  const visiblePresence = new Map(
    await Promise.all(
      conversation.members.map(
        async (member) => [member.userId, await canSeePresence(userId, member.userId)] as const,
      ),
    ),
  );
  const nicknames = await loadNicknames(
    userId,
    conversation.members.map((m) => m.userId),
  );

  const listItem = await mapMembershipToListItem(
    userId,
    {
      conversationId,
      unreadCount: membership.unreadCount,
      importantUnreadCount: membership.importantUnreadCount,
      mutedUntil: membership.mutedUntil,
      pinnedAt: membership.pinnedAt,
      archivedAt: membership.archivedAt,
      notificationMode: membership.notificationMode,
      acceptedAt: membership.acceptedAt,
      conversation,
    },
    draft?.content ?? null,
    peer ? (nicknames.get(peer.userId) ?? null) : null,
    peer ? visiblePresence.get(peer.userId) === true : false,
  );

  let blockedByMe = false;
  let blockedMe = false;
  let canSend = Boolean(membership.acceptedAt) || conversation.type === "GROUP";
  let sendBlockedReason: string | null = null;

  if (conversation.securityMode !== "SERVER_ENCRYPTED") {
    canSend = false;
    sendBlockedReason = "e2ee_not_available";
  }

  if (conversation.securityMode === "SERVER_ENCRYPTED" && conversation.type === "DIRECT" && peer) {
    const blocks = await getBlockState(userId, peer.userId);
    blockedByMe = blocks.blockedByMe;
    blockedMe = blocks.blockedMe;
    if (blockedByMe || blockedMe) {
      canSend = false;
      sendBlockedReason = "blocked";
    } else if (!membership.acceptedAt && listItem.isRequest === false) {
      // Outbound request: sender can still send until declined
      canSend = true;
    } else if (listItem.isRequest) {
      canSend = false;
      sendBlockedReason = "request_pending";
    }
  }

  const sharedWorkspaces =
    conversation.type === "DIRECT" && peer ? await listSharedWorkspaces(userId, peer.userId) : [];

  const memberDisplayStatuses = await redisPresence.getDisplayStatuses(
    conversation.members.map((m) => m.userId),
  );

  return {
    ...listItem,
    members: conversation.members.map((m) => ({
      userId: m.userId,
      role: m.role,
      joinedAt: m.joinedAt.toISOString(),
      user: toDmUserSummary(
        m.user,
        nicknames.get(m.userId) ?? null,
        visiblePresence.get(m.userId) === true,
        visiblePresence.get(m.userId) === true ? memberDisplayStatuses[m.userId] : null,
      ),
    })),
    ownerId: conversation.ownerId,
    historyVisibility: conversation.historyVisibility,
    sharedWorkspaces,
    blockedByMe,
    blockedMe,
    canSend,
    sendBlockedReason,
  };
}

export async function setArchived(
  userId: string,
  conversationId: string,
  archived: boolean,
): Promise<DmConversationDetailDTO> {
  await requireActiveDmMember(userId, conversationId);
  await prisma.dmMember.update({
    where: { conversationId_userId: { conversationId, userId } },
    data: { archivedAt: archived ? new Date() : null },
  });
  const detail = await getConversation(userId, conversationId);
  emitDmConversationUpdated(userId, detail);
  return detail;
}

export async function setPinned(
  userId: string,
  conversationId: string,
  pinned: boolean,
): Promise<DmConversationDetailDTO> {
  await requireActiveDmMember(userId, conversationId);
  await prisma.dmMember.update({
    where: { conversationId_userId: { conversationId, userId } },
    data: {
      pinnedAt: pinned ? new Date() : null,
      pinOrder: pinned ? Date.now() : null,
    },
  });
  const detail = await getConversation(userId, conversationId);
  emitDmConversationUpdated(userId, detail);
  return detail;
}

export async function updateNotificationSettings(
  userId: string,
  conversationId: string,
  input: {
    mode: DmConversationDetailDTO["notificationMode"];
    mutedUntil?: string | null;
    muteBadge?: boolean;
  },
): Promise<DmConversationDetailDTO> {
  await requireActiveDmMember(userId, conversationId);
  await prisma.dmMember.update({
    where: { conversationId_userId: { conversationId, userId } },
    data: {
      notificationMode: input.mode,
      mutedUntil:
        input.mode === "muted"
          ? input.mutedUntil
            ? new Date(input.mutedUntil)
            : new Date(Date.now() + 24 * 60 * 60 * 1000)
          : null,
      muteBadge: input.muteBadge ?? true,
    },
  });
  return getConversation(userId, conversationId);
}

export async function muteConversation(
  userId: string,
  conversationId: string,
  durationMinutes: number,
  muteBadge = true,
): Promise<DmConversationDetailDTO> {
  await requireActiveDmMember(userId, conversationId);
  await prisma.dmMember.update({
    where: { conversationId_userId: { conversationId, userId } },
    data: {
      notificationMode: durationMinutes === 0 ? "default" : "muted",
      mutedUntil: durationMinutes === 0 ? null : new Date(Date.now() + durationMinutes * 60_000),
      muteBadge,
    },
  });
  return getConversation(userId, conversationId);
}
