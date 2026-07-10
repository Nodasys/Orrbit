import type { ReactionSummaryDTO } from "@orrbit/shared";
import { prisma } from "../../lib/prisma.js";

export async function buildReactionSummaries(
  messageId: string,
  currentUserId?: string,
): Promise<ReactionSummaryDTO[]> {
  const rows = await prisma.messageReaction.findMany({
    where: { messageId },
    orderBy: { createdAt: "asc" },
    select: {
      emoji: true,
      emojiUnified: true,
      userId: true,
      user: { select: { id: true, displayName: true, avatarUrl: true } },
    },
  });

  const grouped = new Map<
    string,
    {
      emoji: string;
      emojiUnified: string;
      count: number;
      reactedByCurrentUser: boolean;
      recentUsers: ReactionSummaryDTO["recentUsers"];
    }
  >();

  for (const row of rows) {
    const existing = grouped.get(row.emojiUnified);
    const user = {
      id: row.user.id,
      displayName: row.user.displayName ?? row.user.id,
      avatarUrl: row.user.avatarUrl,
    };
    if (existing) {
      existing.count += 1;
      if (row.userId === currentUserId) existing.reactedByCurrentUser = true;
      if ((existing.recentUsers?.length ?? 0) < 5) {
        existing.recentUsers = [...(existing.recentUsers ?? []), user];
      }
    } else {
      grouped.set(row.emojiUnified, {
        emoji: row.emoji,
        emojiUnified: row.emojiUnified,
        count: 1,
        reactedByCurrentUser: row.userId === currentUserId,
        recentUsers: [user],
      });
    }
  }

  return [...grouped.values()];
}
