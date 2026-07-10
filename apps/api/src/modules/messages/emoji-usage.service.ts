import { prisma } from "../../lib/prisma.js";

export async function recordEmojiUsage(
  userId: string,
  emoji: string,
  emojiUnified: string,
): Promise<void> {
  await prisma.userEmojiUsage.upsert({
    where: { userId_emojiUnified: { userId, emojiUnified } },
    create: { userId, emoji, emojiUnified, useCount: 1 },
    update: { emoji, useCount: { increment: 1 }, lastUsedAt: new Date() },
  });
}

export async function listUserEmojiUsage(userId: string, limit = 24) {
  const rows = await prisma.userEmojiUsage.findMany({
    where: { userId },
    orderBy: [{ lastUsedAt: "desc" }],
    take: limit,
  });
  return rows.map((row) => ({
    emoji: row.emoji,
    emojiUnified: row.emojiUnified,
    useCount: row.useCount,
    lastUsedAt: row.lastUsedAt.toISOString(),
  }));
}
