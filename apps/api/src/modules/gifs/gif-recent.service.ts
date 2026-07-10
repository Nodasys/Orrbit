import type { GifRecentDTO } from "@orrbit/shared";
import { WORKSPACE_PERMISSIONS } from "@orrbit/shared";
import { prisma } from "../../lib/prisma.js";
import { requireWorkspacePermission } from "../../lib/permissions.js";
import { gifItemFromFavorite } from "./gif-settings.service.js";

export async function listRecentGifs(
  userId: string,
  workspaceId: string,
): Promise<GifRecentDTO[]> {
  await requireWorkspacePermission(userId, workspaceId, WORKSPACE_PERMISSIONS.USE_GIFS);
  const rows = await prisma.userRecentGif.findMany({
    where: { userId, workspaceId },
    orderBy: { usedAt: "desc" },
    take: 50,
  });

  const results: GifRecentDTO[] = [];
  for (const row of rows) {
    const gif = await gifItemFromFavorite(workspaceId, row);
    if (!gif) continue;
    results.push({
      id: row.id,
      provider: row.provider,
      providerGifId: row.providerGifId,
      internalGifId: row.internalGifId,
      gif,
      usedAt: row.usedAt.toISOString(),
    });
  }
  return results;
}

export async function recordRecentGif(
  userId: string,
  workspaceId: string,
  input: {
    provider: string;
    providerGifId?: string | null;
    internalGifId?: string | null;
  },
): Promise<void> {
  await prisma.userRecentGif.create({
    data: {
      userId,
      workspaceId,
      provider: input.provider,
      providerGifId: input.providerGifId ?? null,
      internalGifId: input.internalGifId ?? null,
    },
  });
  const stale = await prisma.userRecentGif.findMany({
    where: { userId, workspaceId },
    orderBy: { usedAt: "desc" },
    skip: 100,
    select: { id: true },
  });
  if (stale.length > 0) {
    await prisma.userRecentGif.deleteMany({
      where: { id: { in: stale.map((row) => row.id) } },
    });
  }
}
