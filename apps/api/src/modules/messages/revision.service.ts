import type { MessageRevisionDTO } from "@orrbit/shared";
import type { Prisma } from "@prisma/client";
import { env } from "../../config/env.js";
import { decryptMessageContent } from "../../lib/message-crypto.js";
import { ForbiddenError, NotFoundError } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { requireChannelAccess } from "../../lib/permissions.js";

export async function listRevisions(
  userId: string,
  messageId: string,
): Promise<MessageRevisionDTO[]> {
  if (!env.CHANNEL_EDIT_HISTORY_ENABLED) {
    throw new ForbiddenError("Edit history is disabled");
  }

  const message = await prisma.message.findFirst({
    where: { id: messageId, deletedAt: null },
    select: { id: true, channelId: true },
  });
  if (!message) throw new NotFoundError("Message not found");
  await requireChannelAccess(userId, message.channelId);

  const rows = await prisma.messageRevision.findMany({
    where: { messageId },
    orderBy: { revisionNumber: "desc" },
    include: {
      editor: { select: { id: true, displayName: true, avatarUrl: true } },
    },
  });

  return rows.map((row) => ({
    id: row.id,
    messageId: row.messageId,
    revisionNumber: row.revisionNumber,
    editorId: row.editorId,
    editor: row.editor
      ? {
          id: row.editor.id,
          displayName: row.editor.displayName ?? row.editor.id,
          avatarUrl: row.editor.avatarUrl,
        }
      : null,
    content: decryptMessageContent(row),
    createdAt: row.createdAt.toISOString(),
  }));
}

export async function assertCanEditChannelMessage(
  userId: string,
  message: {
    authorId: string;
    type: string;
    deletedAt: Date | null;
    createdAt: Date;
  },
): Promise<void> {
  if (message.authorId !== userId) {
    throw new ForbiddenError("You can only edit your own messages");
  }
  if (message.type === "system") {
    throw new ForbiddenError("System messages cannot be edited");
  }
  if (message.deletedAt) {
    throw new ForbiddenError("Deleted messages cannot be edited");
  }
  if (env.CHANNEL_EDIT_WINDOW_SECONDS > 0) {
    const ageMs = Date.now() - message.createdAt.getTime();
    if (ageMs > env.CHANNEL_EDIT_WINDOW_SECONDS * 1000) {
      throw new ForbiddenError("Edit window has expired");
    }
  }
}

export async function createRevisionFromChannelMessage(
  message: {
    id: string;
    encryptedContent: string;
    contentIv: string;
    contentAuthTag: string;
    encryptionKeyVersion: number;
  },
  editorId: string,
  db: Prisma.TransactionClient | typeof prisma = prisma,
): Promise<number> {
  if (!env.CHANNEL_EDIT_HISTORY_ENABLED) return 0;

  const last = await db.messageRevision.findFirst({
    where: { messageId: message.id },
    orderBy: { revisionNumber: "desc" },
    select: { revisionNumber: true },
  });
  const revisionNumber = (last?.revisionNumber ?? 0) + 1;

  await db.messageRevision.create({
    data: {
      messageId: message.id,
      revisionNumber,
      editorId,
      encryptedContent: message.encryptedContent,
      contentIv: message.contentIv,
      contentAuthTag: message.contentAuthTag,
      encryptionKeyVersion: message.encryptionKeyVersion,
    },
  });

  const count = await db.messageRevision.count({ where: { messageId: message.id } });
  if (count > env.CHANNEL_MAX_REVISIONS) {
    const oldest = await db.messageRevision.findMany({
      where: { messageId: message.id },
      orderBy: { revisionNumber: "asc" },
      take: count - env.CHANNEL_MAX_REVISIONS,
      select: { id: true },
    });
    if (oldest.length > 0) {
      await db.messageRevision.deleteMany({
        where: { id: { in: oldest.map((r) => r.id) } },
      });
    }
  }

  return revisionNumber;
}
