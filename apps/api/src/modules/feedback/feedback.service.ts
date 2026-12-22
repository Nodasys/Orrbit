import {
  type CreateFeedbackInput,
  type FeedbackDTO,
  type FeedbackInboxQuery,
  type FeedbackKind,
  type FeedbackStatus,
  hasAnyPermission,
  INSTANCE_PERMISSIONS,
  type ListIdeasQuery,
  OPEN_FEEDBACK_STATUSES,
  type UpdateFeedbackInput,
} from "@orrbit/shared";
import type { Prisma } from "@prisma/client";
import { ConflictError, ForbiddenError, NotFoundError } from "../../lib/errors.js";
import { loadInstanceAuthSubject } from "../../lib/instance-authorization.js";
import { prisma } from "../../lib/prisma.js";
import { createNotification } from "../notifications/notification.service.js";

/** Reading every report and changing statuses is for the people who run the instance. */
export const FEEDBACK_TRIAGE_PERMISSIONS = [
  INSTANCE_PERMISSIONS.MANAGE_INSTANCE,
  INSTANCE_PERMISSIONS.VIEW_DIAGNOSTICS,
] as const;

const LIST_LIMIT = 200;

const feedbackInclude = {
  author: {
    select: { id: true, displayName: true, username: true, avatarUrl: true, deletedAt: true },
  },
} satisfies Prisma.FeedbackInclude;

type FeedbackRow = Prisma.FeedbackGetPayload<{ include: typeof feedbackInclude }>;

export async function canTriageFeedback(userId: string): Promise<boolean> {
  try {
    const subject = await loadInstanceAuthSubject(userId);
    return !subject.disabledAt && hasAnyPermission(subject, FEEDBACK_TRIAGE_PERMISSIONS);
  } catch {
    return false;
  }
}

async function requireTriage(userId: string): Promise<void> {
  if (!(await canTriageFeedback(userId))) throw new ForbiddenError("Insufficient permissions");
}

function toDTO(
  row: FeedbackRow,
  viewerId: string,
  options: { voted: boolean; triage: boolean },
): FeedbackDTO {
  const author = row.author && !row.author.deletedAt ? row.author : null;
  const mine = row.authorId === viewerId;
  return {
    id: row.id,
    kind: row.kind,
    status: row.status,
    title: row.title,
    details: row.details,
    author: author
      ? {
          id: author.id,
          displayName: author.displayName?.trim() || author.username,
          avatarUrl: author.avatarUrl,
        }
      : null,
    mine,
    voteCount: row.voteCount,
    hasVoted: options.voted,
    adminNote: row.adminNote,
    diagnostics:
      mine || options.triage
        ? ((row.diagnostics as Record<string, string | number | boolean | null> | null) ?? null)
        : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function votedIds(userId: string, feedbackIds: string[]): Promise<Set<string>> {
  if (feedbackIds.length === 0) return new Set();
  const votes = await prisma.feedbackVote.findMany({
    where: { userId, feedbackId: { in: feedbackIds } },
    select: { feedbackId: true },
  });
  return new Set(votes.map((vote) => vote.feedbackId));
}

async function toDTOs(rows: FeedbackRow[], viewerId: string): Promise<FeedbackDTO[]> {
  const [voted, triage] = await Promise.all([
    votedIds(
      viewerId,
      rows.map((row) => row.id),
    ),
    canTriageFeedback(viewerId),
  ]);
  return rows.map((row) => toDTO(row, viewerId, { voted: voted.has(row.id), triage }));
}

export async function createFeedback(
  userId: string,
  input: CreateFeedbackInput,
): Promise<FeedbackDTO> {
  const row = await prisma.$transaction(async (tx) => {
    const created = await tx.feedback.create({
      data: {
        kind: input.kind,
        title: input.title,
        details: input.details,
        authorId: userId,
        diagnostics: (input.diagnostics as Prisma.InputJsonObject | undefined) ?? undefined,
        // An idea starts with its author's vote.
        voteCount: input.kind === "idea" ? 1 : 0,
      },
      include: feedbackInclude,
    });
    if (input.kind === "idea") {
      await tx.feedbackVote.create({ data: { feedbackId: created.id, userId } });
    }
    return created;
  });
  return toDTO(row, userId, { voted: input.kind === "idea", triage: false });
}

function statusesFor(filter: ListIdeasQuery["filter"]): FeedbackStatus[] | undefined {
  if (filter === "open") return [...OPEN_FEEDBACK_STATUSES];
  if (filter === "done") return ["done"];
  if (filter === "declined") return ["declined"];
  return undefined;
}

export async function listIdeas(userId: string, query: ListIdeasQuery): Promise<FeedbackDTO[]> {
  const statuses = statusesFor(query.filter);
  const rows = await prisma.feedback.findMany({
    where: { kind: "idea", ...(statuses ? { status: { in: statuses } } : {}) },
    orderBy:
      query.sort === "top"
        ? [{ voteCount: "desc" }, { createdAt: "desc" }]
        : [{ createdAt: "desc" }],
    take: LIST_LIMIT,
    include: feedbackInclude,
  });
  return toDTOs(rows, userId);
}

export async function listMine(userId: string): Promise<FeedbackDTO[]> {
  const rows = await prisma.feedback.findMany({
    where: { authorId: userId },
    orderBy: { createdAt: "desc" },
    take: LIST_LIMIT,
    include: feedbackInclude,
  });
  return toDTOs(rows, userId);
}

export async function listInbox(userId: string, query: FeedbackInboxQuery): Promise<FeedbackDTO[]> {
  await requireTriage(userId);
  const rows = await prisma.feedback.findMany({
    where: {
      ...(query.kind ? { kind: query.kind } : {}),
      ...(query.status ? { status: query.status } : {}),
    },
    orderBy: [{ createdAt: "desc" }],
    take: LIST_LIMIT,
    include: feedbackInclude,
  });
  return toDTOs(rows, userId);
}

async function loadVisible(userId: string, feedbackId: string): Promise<FeedbackRow> {
  const row = await prisma.feedback.findUnique({
    where: { id: feedbackId },
    include: feedbackInclude,
  });
  // A problem report exists only for its author and the people who triage.
  if (
    !row ||
    (row.kind === "problem" && row.authorId !== userId && !(await canTriageFeedback(userId)))
  ) {
    throw new NotFoundError("Feedback not found");
  }
  return row;
}

export async function setVote(
  userId: string,
  feedbackId: string,
  voted: boolean,
): Promise<FeedbackDTO> {
  const row = await loadVisible(userId, feedbackId);
  if (row.kind !== "idea") throw new ConflictError("Only ideas can be voted on");

  await prisma.$transaction(async (tx) => {
    if (voted) {
      const created = await tx.feedbackVote.createMany({
        data: [{ feedbackId, userId }],
        skipDuplicates: true,
      });
      if (created.count > 0) {
        await tx.feedback.update({
          where: { id: feedbackId },
          data: { voteCount: { increment: 1 } },
        });
      }
    } else {
      const removed = await tx.feedbackVote.deleteMany({ where: { feedbackId, userId } });
      if (removed.count > 0) {
        await tx.feedback.update({
          where: { id: feedbackId },
          data: { voteCount: { decrement: removed.count } },
        });
      }
    }
  });
  const fresh = await prisma.feedback.findUniqueOrThrow({
    where: { id: feedbackId },
    include: feedbackInclude,
  });
  return toDTO(fresh, userId, { voted, triage: await canTriageFeedback(userId) });
}

export async function updateFeedback(
  userId: string,
  feedbackId: string,
  input: UpdateFeedbackInput,
): Promise<FeedbackDTO> {
  await requireTriage(userId);
  const before = await prisma.feedback.findUnique({ where: { id: feedbackId } });
  if (!before) throw new NotFoundError("Feedback not found");

  const row = await prisma.feedback.update({
    where: { id: feedbackId },
    data: {
      ...(input.status !== undefined ? { status: input.status } : {}),
      ...(input.adminNote !== undefined ? { adminNote: input.adminNote || null } : {}),
    },
    include: feedbackInclude,
  });

  const statusChanged = input.status !== undefined && input.status !== before.status;
  const noteChanged =
    input.adminNote !== undefined && (input.adminNote || null) !== before.adminNote;
  if (row.authorId && row.authorId !== userId && (statusChanged || noteChanged)) {
    await notifyAuthor(row.authorId, row.id, row.kind, row.title, row.status, row.updatedAt).catch(
      () => undefined,
    );
  }

  const voted = await votedIds(userId, [row.id]);
  return toDTO(row, userId, { voted: voted.has(row.id), triage: true });
}

async function notifyAuthor(
  authorId: string,
  feedbackId: string,
  kind: FeedbackKind,
  title: string,
  status: FeedbackStatus,
  updatedAt: Date,
): Promise<void> {
  await createNotification({
    userId: authorId,
    type: "FEEDBACK_UPDATED",
    preview: title,
    metadata: { feedbackId, feedbackKind: kind, feedbackStatus: status },
    deduplicationKey: `feedback:${feedbackId}:${updatedAt.getTime()}`,
  });
}

export async function deleteFeedback(userId: string, feedbackId: string): Promise<void> {
  const row = await prisma.feedback.findUnique({ where: { id: feedbackId } });
  if (!row) throw new NotFoundError("Feedback not found");
  const triage = await canTriageFeedback(userId);
  // Authors may take back what nobody has looked at yet.
  if (!triage && !(row.authorId === userId && row.status === "new")) {
    throw new ForbiddenError("This feedback can no longer be deleted");
  }
  await prisma.feedback.delete({ where: { id: feedbackId } });
}
