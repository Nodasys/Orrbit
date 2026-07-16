import {
  type AddConversationLabelInput,
  type AssignConversationInput,
  type ConversationDTO,
  type ConversationMessageDTO,
  type ConversationMessagePageDTO,
  type ConversationPageDTO,
  type CreateConversationInput,
  type CreateConversationMessageInput,
  type ListConversationMessagesQuery,
  type ListConversationsQuery,
  type UpdateConversationInput,
  type UpdateConversationPriorityInput,
  type UpdateConversationStatusInput,
} from "@orrbit/shared";
import type { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import {
  toConversationDTO,
  toConversationMessageDTO,
  toConversationSummaryDTO,
} from "../../lib/mappers.js";
import { toEncryptedMessageFields } from "../../lib/message-crypto.js";
import { NotFoundError } from "../../lib/errors.js";
import {
  requireConversationAccess,
  requireWorkspaceChannel,
  requireWorkspaceFolder,
  requireWorkspaceLabels,
  requireWorkspaceMembership,
  requireWorkspaceTeams,
  requireWorkspaceUsers,
} from "../../lib/permissions.js";
import {
  emitConversationAssignmentUpdated,
  emitConversationLabelsUpdated,
  emitConversationMessageNew,
  emitConversationPriorityUpdated,
  emitConversationStatusUpdated,
} from "../../websocket/emitter.js";

const conversationUserSelect = {
  id: true,
  email: true,
  displayName: true,
  avatarUrl: true,
  jobTitle: true,
  phone: true,
  company: true,
  location: true,
} as const;

const messageInclude = {
  author: { select: conversationUserSelect },
  mentions: { orderBy: { createdAt: "asc" } },
} satisfies Prisma.ConversationMessageInclude;

const conversationInclude = {
  createdBy: { select: conversationUserSelect },
  assignedUser: { select: conversationUserSelect },
  assignedTeam: {
    include: {
      members: {
        orderBy: { createdAt: "asc" },
        include: { user: { select: conversationUserSelect } },
      },
    },
  },
  folder: true,
  channel: true,
  labels: {
    orderBy: { createdAt: "asc" },
    include: { label: true },
  },
  participants: {
    orderBy: { createdAt: "asc" },
    include: { user: { select: conversationUserSelect } },
  },
  messages: {
    where: { deletedAt: null },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 1,
    include: messageInclude,
  },
  _count: {
    select: {
      participants: true,
      messages: { where: { type: "private_note", deletedAt: null } },
    },
  },
} satisfies Prisma.ConversationInclude;

async function validateConversationReferences(
  userId: string,
  workspaceId: string,
  refs: {
    assignedUserId?: string | null;
    assignedTeamId?: string | null;
    folderId?: string | null;
    channelId?: string | null;
    participantIds?: readonly string[];
    labelIds?: readonly string[];
  },
): Promise<void> {
  await Promise.all([
    requireWorkspaceUsers(
      workspaceId,
      [
        ...(refs.assignedUserId ? [refs.assignedUserId] : []),
        ...(refs.participantIds ?? []),
      ],
    ),
    requireWorkspaceTeams(
      workspaceId,
      refs.assignedTeamId ? [refs.assignedTeamId] : [],
    ),
    requireWorkspaceLabels(workspaceId, refs.labelIds ?? []),
    requireWorkspaceFolder(workspaceId, refs.folderId),
    requireWorkspaceChannel(userId, workspaceId, refs.channelId),
  ]);
}

function filterWhere(
  userId: string,
  query: ListConversationsQuery,
): Prisma.ConversationWhereInput {
  const where: Prisma.ConversationWhereInput = {
    workspaceId: query.workspaceId,
    deletedAt: null,
    ...(query.status ? { status: query.status } : {}),
    ...(query.priority ? { priority: query.priority } : {}),
    ...(query.assignedUserId ? { assignedUserId: query.assignedUserId } : {}),
    ...(query.assignedTeamId ? { assignedTeamId: query.assignedTeamId } : {}),
    ...(query.folderId ? { folderId: query.folderId } : {}),
    ...(query.labelId
      ? { labels: { some: { labelId: query.labelId } } }
      : {}),
    ...(query.kind ? { kind: query.kind } : {}),
    ...(query.source ? { source: query.source } : {}),
    ...(query.search
      ? {
          AND: [
            {
              OR: [
                { title: { contains: query.search, mode: "insensitive" } },
                {
                  description: {
                    contains: query.search,
                    mode: "insensitive",
                  },
                },
              ],
            },
          ],
        }
      : {}),
  };

  if (query.filter === "mine") {
    where.OR = [
      { assignedUserId: userId },
      { assignedTeam: { members: { some: { userId } } } },
    ];
  } else if (query.filter === "unassigned") {
    where.assignedUserId = null;
    where.assignedTeamId = null;
  } else if (query.filter === "mentions") {
    where.mentions = { some: { userId } };
  } else if (query.filter === "participating") {
    where.participants = { some: { userId } };
  } else if (query.filter === "unattended") {
    where.assignedUserId = null;
    where.assignedTeamId = null;
    where.status = "open";
  }
  return where;
}

function conversationOrder(
  sort: ListConversationsQuery["sort"],
): Prisma.ConversationOrderByWithRelationInput[] {
  if (sort === "oldest") {
    return [{ createdAt: "asc" }, { id: "asc" }];
  }
  if (sort === "priority") {
    return [{ priority: "desc" }, { lastActivityAt: "desc" }, { id: "desc" }];
  }
  return [{ lastActivityAt: "desc" }, { id: "desc" }];
}

export async function listConversations(
  userId: string,
  query: ListConversationsQuery,
): Promise<ConversationPageDTO> {
  await requireWorkspaceMembership(userId, query.workspaceId);
  await validateConversationReferences(userId, query.workspaceId, {
    assignedUserId: query.assignedUserId,
    assignedTeamId: query.assignedTeamId,
    folderId: query.folderId,
    labelIds: query.labelId ? [query.labelId] : [],
  });

  if (query.before) {
    const cursor = await prisma.conversation.findFirst({
      where: {
        id: query.before,
        workspaceId: query.workspaceId,
        deletedAt: null,
      },
      select: { id: true },
    });
    if (!cursor) throw new NotFoundError("Conversation cursor not found");
  }

  const rows = await prisma.conversation.findMany({
    where: filterWhere(userId, query),
    orderBy: conversationOrder(query.sort),
    take: query.limit + 1,
    ...(query.before ? { cursor: { id: query.before }, skip: 1 } : {}),
    include: conversationInclude,
  });
  const hasMore = rows.length > query.limit;
  const page = hasMore ? rows.slice(0, query.limit) : rows;
  const { resolveVisibleEmail } = await import("../dm/privacy.resolver.js");
  const subjectIds = new Set<string>();
  for (const row of page) {
    subjectIds.add(row.createdBy.id);
    if (row.assignedUser) subjectIds.add(row.assignedUser.id);
  }
  const emailVisibility = new Map<string, string>();
  await Promise.all(
    [...subjectIds].map(async (subjectId) => {
      const row = page.find(
        (r) => r.createdBy.id === subjectId || r.assignedUser?.id === subjectId,
      );
      const email =
        row?.createdBy.id === subjectId
          ? row.createdBy.email
          : row?.assignedUser?.email ?? "";
      emailVisibility.set(subjectId, await resolveVisibleEmail(userId, subjectId, email));
    }),
  );
  return {
    conversations: page.map((row) => toConversationSummaryDTO(row, userId, emailVisibility)),
    hasMore,
    nextCursor: hasMore ? (page.at(-1)?.id ?? null) : null,
  };
}

export async function createConversation(
  userId: string,
  input: CreateConversationInput,
): Promise<ConversationDTO> {
  await requireWorkspaceMembership(userId, input.workspaceId);
  await validateConversationReferences(userId, input.workspaceId, input);

  const participantIds = [...new Set([userId, ...input.participantIds])];
  const labelIds = [...new Set(input.labelIds)];
  const conversation = await prisma.$transaction(async (tx) => {
    const created = await tx.conversation.create({
      data: {
        workspaceId: input.workspaceId,
        title: input.title,
        description: input.description ?? null,
        kind: input.kind,
        source: input.source,
        priority: input.priority,
        createdById: userId,
        assignedUserId: input.assignedUserId ?? null,
        assignedTeamId: input.assignedTeamId ?? null,
        folderId: input.folderId ?? null,
        channelId: input.channelId ?? null,
        dueAt: input.dueAt ? new Date(input.dueAt) : null,
        participants: {
          create: participantIds.map((participantId) => ({
            userId: participantId,
          })),
        },
        labels: {
          create: labelIds.map((labelId) => ({ labelId })),
        },
      },
      select: { id: true },
    });

    if (input.initialMessage) {
      await createMessageInTransaction(
        tx,
        created.id,
        input.workspaceId,
        userId,
        { content: input.initialMessage, type: "reply" },
      );
    }
    return created;
  });
  return getConversationRecord(userId, conversation.id);
}

async function getConversationRecord(
  userId: string,
  conversationId: string,
): Promise<ConversationDTO> {
  const row = await prisma.conversation.findUniqueOrThrow({
    where: { id: conversationId },
    include: conversationInclude,
  });
  return toConversationDTO(row, userId);
}

export async function getConversation(
  userId: string,
  conversationId: string,
  query: ListConversationMessagesQuery,
): Promise<{
  conversation: ConversationDTO;
  messagePage: ConversationMessagePageDTO;
}> {
  await requireConversationAccess(userId, conversationId);
  const [conversation, messagePage] = await Promise.all([
    getConversationRecord(userId, conversationId),
    listConversationMessages(userId, conversationId, query, true),
  ]);
  return { conversation, messagePage };
}

export async function updateConversation(
  userId: string,
  conversationId: string,
  input: UpdateConversationInput,
): Promise<ConversationDTO> {
  const access = await requireConversationAccess(userId, conversationId);
  await validateConversationReferences(userId, access.workspaceId, input);
  await prisma.conversation.update({
    where: { id: conversationId },
    data: {
      ...input,
      dueAt:
        input.dueAt === undefined
          ? undefined
          : input.dueAt
            ? new Date(input.dueAt)
            : null,
    },
  });
  return getConversationRecord(userId, conversationId);
}

export async function listConversationMessages(
  userId: string,
  conversationId: string,
  query: ListConversationMessagesQuery,
  accessChecked = false,
): Promise<ConversationMessagePageDTO> {
  if (!accessChecked) await requireConversationAccess(userId, conversationId);
  if (query.before) {
    const cursor = await prisma.conversationMessage.findFirst({
      where: { id: query.before, conversationId, deletedAt: null },
      select: { id: true },
    });
    if (!cursor) throw new NotFoundError("Message cursor not found");
  }
  const rows = await prisma.conversationMessage.findMany({
    where: { conversationId, deletedAt: null },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: query.limit + 1,
    ...(query.before ? { cursor: { id: query.before }, skip: 1 } : {}),
    include: messageInclude,
  });
  const hasMore = rows.length > query.limit;
  const page = hasMore ? rows.slice(0, query.limit) : rows;
  const nextCursor = hasMore ? (page.at(-1)?.id ?? null) : null;
  return {
    messages: page.reverse().map(toConversationMessageDTO),
    hasMore,
    nextCursor,
  };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function mentionedUsers(
  tx: Prisma.TransactionClient,
  workspaceId: string,
  content: string,
): Promise<string[]> {
  const members = await tx.workspaceMember.findMany({
    where: { workspaceId, user: { deletedAt: null } },
    select: { user: { select: { id: true, displayName: true } } },
  });
  const claimedRanges: Array<[number, number]> = [];
  const mentioned = new Set<string>();
  const sorted = members.sort((a, b) => {
    const aName = a.user.displayName ?? a.user.id;
    const bName = b.user.displayName ?? b.user.id;
    return bName.length - aName.length;
  });

  for (const { user } of sorted) {
    const mentionName = user.displayName ?? user.id;
    const pattern = new RegExp(
      `(^|[\\s([{])@${escapeRegExp(mentionName)}(?=$|[\\s.,!?;:)\\]}])`,
      "gu",
    );
    for (const match of content.matchAll(pattern)) {
      const prefixLength = match[1]?.length ?? 0;
      const start = (match.index ?? 0) + prefixLength;
      const end = start + mentionName.length + 1;
      if (
        claimedRanges.some(
          ([from, to]) =>
            start < to && end > from && (start !== from || end !== to),
        )
      ) {
        continue;
      }
      claimedRanges.push([start, end]);
      mentioned.add(user.id);
    }
  }
  return [...mentioned];
}

async function createMessageInTransaction(
  tx: Prisma.TransactionClient,
  conversationId: string,
  workspaceId: string,
  userId: string,
  input: CreateConversationMessageInput,
): Promise<string> {
  if (input.mentionedUserIds) {
    const uniqueIds = [...new Set(input.mentionedUserIds)];
    const count = await tx.workspaceMember.count({
      where: {
        workspaceId,
        userId: { in: uniqueIds },
        user: { deletedAt: null },
      },
    });
    if (count !== uniqueIds.length) {
      throw new NotFoundError(
        "One or more mentioned users do not belong to this workspace",
      );
    }
  }

  const mentionIds = await mentionedUsers(tx, workspaceId, input.content);
  const message = await tx.conversationMessage.create({
    data: {
      conversationId,
      authorId: userId,
      type: input.type,
      ...toEncryptedMessageFields(input.content),
      mentions: {
        create: mentionIds.map((mentionedUserId) => ({
          conversationId,
          userId: mentionedUserId,
        })),
      },
    },
    select: { id: true },
  });
  await tx.conversation.update({
    where: { id: conversationId },
    data: {
      lastActivityAt: new Date(),
      participants: {
        upsert: {
          where: { conversationId_userId: { conversationId, userId } },
          create: { userId, unreadCount: 0 },
          update: { unreadCount: 0, lastReadAt: new Date() },
        },
        updateMany: {
          where: { userId: { not: userId } },
          data: { unreadCount: { increment: 1 } },
        },
      },
    },
  });
  return message.id;
}

export async function createConversationMessage(
  userId: string,
  conversationId: string,
  input: CreateConversationMessageInput,
): Promise<ConversationMessageDTO> {
  const access = await requireConversationAccess(userId, conversationId);
  const messageId = await prisma.$transaction((tx) =>
    createMessageInTransaction(
      tx,
      conversationId,
      access.workspaceId,
      userId,
      input,
    ),
  );
  const message = await prisma.conversationMessage.findUniqueOrThrow({
    where: { id: messageId },
    include: messageInclude,
  });
  const dto = toConversationMessageDTO(message);
  emitConversationMessageNew(conversationId, dto);

  const mentionedUserIds = message.mentions.map((mention) => mention.userId);
  void import("../notifications/notification.service.js")
    .then(({ notifyConversationRecipients }) =>
      notifyConversationRecipients({
        authorId: userId,
        workspaceId: access.workspaceId,
        conversationId,
        messageId: message.id,
        content: input.content,
        mentionedUserIds,
      }),
    )
    .catch(() => undefined);

  return dto;
}

export async function assignConversation(
  userId: string,
  conversationId: string,
  input: AssignConversationInput,
): Promise<ConversationDTO> {
  const access = await requireConversationAccess(userId, conversationId);
  await validateConversationReferences(userId, access.workspaceId, input);
  await prisma.conversation.update({
    where: { id: conversationId },
    data: input,
  });
  const conversation = await getConversationRecord(userId, conversationId);
  emitConversationAssignmentUpdated({
    conversationId,
    assignment: conversation.assignment,
    updatedAt: conversation.updatedAt,
  });
  return conversation;
}

export async function updateConversationStatus(
  userId: string,
  conversationId: string,
  input: UpdateConversationStatusInput,
): Promise<ConversationDTO> {
  await requireConversationAccess(userId, conversationId);
  await prisma.conversation.update({
    where: { id: conversationId },
    data: { status: input.status },
  });
  const conversation = await getConversationRecord(userId, conversationId);
  emitConversationStatusUpdated({
    conversationId,
    status: conversation.status,
    updatedAt: conversation.updatedAt,
  });
  return conversation;
}

export async function updateConversationPriority(
  userId: string,
  conversationId: string,
  input: UpdateConversationPriorityInput,
): Promise<ConversationDTO> {
  await requireConversationAccess(userId, conversationId);
  await prisma.conversation.update({
    where: { id: conversationId },
    data: { priority: input.priority },
  });
  const conversation = await getConversationRecord(userId, conversationId);
  emitConversationPriorityUpdated({
    conversationId,
    priority: conversation.priority,
    updatedAt: conversation.updatedAt,
  });
  return conversation;
}

export async function addConversationLabel(
  userId: string,
  conversationId: string,
  input: AddConversationLabelInput,
): Promise<ConversationDTO> {
  const access = await requireConversationAccess(userId, conversationId);
  await requireWorkspaceLabels(access.workspaceId, [input.labelId]);
  await prisma.$transaction([
    prisma.conversationLabel.upsert({
      where: {
        conversationId_labelId: {
          conversationId,
          labelId: input.labelId,
        },
      },
      create: { conversationId, labelId: input.labelId },
      update: {},
    }),
    prisma.conversation.update({
      where: { id: conversationId },
      data: { updatedAt: new Date() },
    }),
  ]);
  const conversation = await getConversationRecord(userId, conversationId);
  emitConversationLabelsUpdated({
    conversationId,
    labels: conversation.labels,
    updatedAt: conversation.updatedAt,
  });
  return conversation;
}

export async function removeConversationLabel(
  userId: string,
  conversationId: string,
  labelId: string,
): Promise<ConversationDTO> {
  const access = await requireConversationAccess(userId, conversationId);
  await requireWorkspaceLabels(access.workspaceId, [labelId]);
  const existing = await prisma.conversationLabel.findUnique({
    where: { conversationId_labelId: { conversationId, labelId } },
    select: { id: true },
  });
  if (!existing) throw new NotFoundError("Conversation label not found");
  await prisma.$transaction([
    prisma.conversationLabel.delete({ where: { id: existing.id } }),
    prisma.conversation.update({
      where: { id: conversationId },
      data: { updatedAt: new Date() },
    }),
  ]);
  const conversation = await getConversationRecord(userId, conversationId);
  emitConversationLabelsUpdated({
    conversationId,
    labels: conversation.labels,
    updatedAt: conversation.updatedAt,
  });
  return conversation;
}
