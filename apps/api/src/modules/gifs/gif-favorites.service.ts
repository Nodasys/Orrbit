import type { GifFavoriteDTO, GifItemDTO } from "@orrbit/shared";
import { WORKSPACE_PERMISSIONS } from "@orrbit/shared";
import { prisma } from "../../lib/prisma.js";
import { NotFoundError } from "../../lib/errors.js";
import { requireWorkspacePermission } from "../../lib/permissions.js";
import { gifItemFromFavorite } from "./gif-settings.service.js";

export async function listGifFavorites(
  userId: string,
  workspaceId: string,
): Promise<GifFavoriteDTO[]> {
  await requireWorkspacePermission(userId, workspaceId, WORKSPACE_PERMISSIONS.USE_GIFS);
  const rows = await prisma.userGifFavorite.findMany({
    where: { userId, workspaceId },
    orderBy: { createdAt: "desc" },
    take: 100,
  });

  const results: GifFavoriteDTO[] = [];
  for (const row of rows) {
    const gif = await gifItemFromFavorite(workspaceId, row);
    if (!gif) continue;
    results.push({
      id: row.id,
      provider: row.provider,
      providerGifId: row.providerGifId,
      internalGifId: row.internalGifId,
      gif,
      createdAt: row.createdAt.toISOString(),
    });
  }
  return results;
}

export async function addGifFavorite(
  userId: string,
  workspaceId: string,
  input: {
    provider: string;
    providerGifId?: string;
    internalGifId?: string;
    gif?: GifItemDTO;
  },
): Promise<GifFavoriteDTO> {
  await requireWorkspacePermission(userId, workspaceId, WORKSPACE_PERMISSIONS.USE_GIFS);
  const metadata = input.gif
    ? {
        title: input.gif.title,
        originalUrl: input.gif.originalUrl,
        previewUrl: input.gif.previewUrl,
        width: input.gif.width,
        height: input.gif.height,
      }
    : {};

  const existing = await prisma.userGifFavorite.findFirst({
    where: {
      userId,
      workspaceId,
      provider: input.provider,
      providerGifId: input.providerGifId ?? null,
      internalGifId: input.internalGifId ?? null,
    },
  });

  const favorite = existing
    ? await prisma.userGifFavorite.update({
        where: { id: existing.id },
        data: { metadata },
      })
    : await prisma.userGifFavorite.create({
        data: {
          userId,
          workspaceId,
          provider: input.provider,
          providerGifId: input.providerGifId ?? null,
          internalGifId: input.internalGifId ?? null,
          metadata,
        },
      });

  const gif = await gifItemFromFavorite(workspaceId, favorite);
  if (!gif) throw new NotFoundError("GIF not found");
  return {
    id: favorite.id,
    provider: favorite.provider,
    providerGifId: favorite.providerGifId,
    internalGifId: favorite.internalGifId,
    gif,
    createdAt: favorite.createdAt.toISOString(),
  };
}

export async function removeGifFavorite(
  userId: string,
  workspaceId: string,
  favoriteId: string,
): Promise<void> {
  await requireWorkspacePermission(userId, workspaceId, WORKSPACE_PERMISSIONS.USE_GIFS);
  await prisma.userGifFavorite.deleteMany({
    where: { id: favoriteId, userId, workspaceId },
  });
}
