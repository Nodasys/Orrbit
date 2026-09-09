import type { DmMessageRevisionDTO } from "@orrbit/shared";
import type { Prisma } from "@prisma/client";
import { env } from "../../config/env.js";
import { ForbiddenError } from "../../lib/errors.js";
import { decryptMessageContent } from "../../lib/message-crypto.js";
import { prisma } from "../../lib/prisma.js";
import { requireDmMessageAccess } from "./dm-access.js";
import { toDmUserSummary } from "./dm-mapper.js";

export async function listRevisions(
  userId: string,
  messageId: string,
): Promise<DmMessageRevisionDTO[]> {
  if (!env.DM_EDIT_HISTORY_ENABLED) {
    throw new ForbiddenError("Edit history is disabled");
  }

  const { message, member } = await requireDmMessageAccess(userId, messageId);

  if (env.DM_EDIT_HISTORY_VISIBILITY === "author_admins") {
    const isAuthor = message.senderId === userId;
    const isGroupAdmin = message.conversation.type === "GROUP" && member.role === "OWNER";
    if (!isAuthor && !isGroupAdmin) {
      throw new ForbiddenError("You cannot view edit history for this message");
    }
  }

  const rows = await prisma.dmMessageRevision.findMany({
    where: { messageId },
    orderBy: { revisionNumber: "desc" },
    include: {
      editor: {
        select: {
          id: true,
          username: true,
          displayName: true,
          avatarUrl: true,
          customStatus: true,
          presenceStatus: true,
        },
      },
    },
  });

  return rows.map((row) => ({
    id: row.id,
    messageId: row.messageId,
    revisionNumber: row.revisionNumber,
    editorId: row.editorId,
    editor: row.editor ? toDmUserSummary(row.editor) : null,
    content: decryptMessageContent(row),
    createdAt: row.createdAt.toISOString(),
  }));
}

export async function assertCanEditMessage(
  userId: string,
  message: {
    id: string;
    senderId: string;
    type: string;
    deletedAt: Date | null;
    deletedForEveryone: boolean;
    createdAt: Date;
  },
): Promise<void> {
  if (!env.DM_EDITING_ENABLED) {
    throw new ForbiddenError("Message editing is disabled");
  }
  if (message.senderId !== userId) {
    throw new ForbiddenError("Only the sender can edit this message");
  }
  if (message.type !== "text") {
    throw new ForbiddenError("System messages cannot be edited");
  }
  if (message.deletedAt || message.deletedForEveryone) {
    throw new ForbiddenError("Deleted messages cannot be edited");
  }
  if (env.DM_EDIT_WINDOW_SECONDS > 0) {
    const ageMs = Date.now() - message.createdAt.getTime();
    if (ageMs > env.DM_EDIT_WINDOW_SECONDS * 1000) {
      throw new ForbiddenError("Edit window has expired");
    }
  }
}

/** Persist previous ciphertext as a revision and trim oldest over the cap. */
export async function createRevisionFromMessage(
  message: {
    id: string;
    encryptedContent: string;
    contentIv: string;
    contentAuthTag: string;
    encryptionKeyVersion: number;
    searchText: string | null;
  },
  editorId: string,
  db: Prisma.TransactionClient | typeof prisma = prisma,
): Promise<number> {
  if (!env.DM_EDIT_HISTORY_ENABLED) return 0;

  const last = await db.dmMessageRevision.findFirst({
    where: { messageId: message.id },
    orderBy: { revisionNumber: "desc" },
    select: { revisionNumber: true },
  });
  const revisionNumber = (last?.revisionNumber ?? 0) + 1;

  await db.dmMessageRevision.create({
    data: {
      messageId: message.id,
      revisionNumber,
      editorId,
      encryptedContent: message.encryptedContent,
      contentIv: message.contentIv,
      contentAuthTag: message.contentAuthTag,
      encryptionKeyVersion: message.encryptionKeyVersion,
      searchTextPrevious: message.searchText,
    },
  });

  const count = await db.dmMessageRevision.count({ where: { messageId: message.id } });
  if (count > env.DM_MAX_REVISIONS) {
    const oldest = await db.dmMessageRevision.findMany({
      where: { messageId: message.id },
      orderBy: { revisionNumber: "asc" },
      take: count - env.DM_MAX_REVISIONS,
      select: { id: true },
    });
    if (oldest.length > 0) {
      await db.dmMessageRevision.deleteMany({
        where: { id: { in: oldest.map((r) => r.id) } },
      });
    }
  }

  return revisionNumber;
}

export async function getRevisionCount(messageId: string): Promise<number> {
  if (!env.DM_EDIT_HISTORY_ENABLED) return 0;
  return prisma.dmMessageRevision.count({ where: { messageId } });
}
