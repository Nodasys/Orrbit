import type { FastifyInstance } from "fastify";
import {
  gifFavoriteInputSchema,
  gifSearchQuerySchema,
  updateWorkspaceGifSchema,
  updateWorkspaceGifSettingsSchema,
  workspaceGifQuerySchema,
  workspaceIdParamSchema,
} from "@orrbit/shared";
import { authenticate, requireUser } from "../../middlewares/authenticate.js";
import { BadRequestError } from "../../lib/errors.js";
import * as gifSettingsService from "./gif-settings.service.js";
import * as gifLibraryService from "./gif-library.service.js";
import * as gifFavoritesService from "./gif-favorites.service.js";
import * as gifRecentService from "./gif-recent.service.js";
import { searchWorkspaceGifs, trendingWorkspaceGifs } from "./gif.service.js";

export async function gifRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", authenticate);

  app.get("/workspaces/:workspaceId/gif-settings", async (request) => {
    const { id } = requireUser(request);
    const { workspaceId } = workspaceIdParamSchema.parse(request.params);
    const settings = await gifSettingsService.getWorkspaceGifSettings(id, workspaceId);
    return { settings };
  });

  app.patch("/workspaces/:workspaceId/gif-settings", async (request) => {
    const { id } = requireUser(request);
    const { workspaceId } = workspaceIdParamSchema.parse(request.params);
    const input = updateWorkspaceGifSettingsSchema.parse(request.body);
    const settings = await gifSettingsService.updateWorkspaceGifSettings(id, workspaceId, input);
    return { settings };
  });

  app.post("/workspaces/:workspaceId/gif-settings/test", async (request) => {
    const { id } = requireUser(request);
    const { workspaceId } = workspaceIdParamSchema.parse(request.params);
    return gifSettingsService.testWorkspaceGifProvider(id, workspaceId);
  });

  app.delete("/workspaces/:workspaceId/gif-settings/provider-key", async (request) => {
    const { id } = requireUser(request);
    const { workspaceId } = workspaceIdParamSchema.parse(request.params);
    const settings = await gifSettingsService.removeWorkspaceGifProviderKey(id, workspaceId);
    return { settings };
  });

  app.get("/workspaces/:workspaceId/gifs/search", async (request) => {
    const { id } = requireUser(request);
    const { workspaceId } = workspaceIdParamSchema.parse(request.params);
    return searchWorkspaceGifs(id, workspaceId, request.query);
  });

  app.get("/workspaces/:workspaceId/gifs/trending", async (request) => {
    const { id } = requireUser(request);
    const { workspaceId } = workspaceIdParamSchema.parse(request.params);
    return trendingWorkspaceGifs(id, workspaceId, request.query);
  });

  app.get("/workspaces/:workspaceId/gifs", async (request) => {
    const { id } = requireUser(request);
    const { workspaceId } = workspaceIdParamSchema.parse(request.params);
    const query = workspaceGifQuerySchema.parse(request.query);
    return gifLibraryService.listWorkspaceGifs(id, workspaceId, query);
  });

  app.post("/workspaces/:workspaceId/gifs", async (request, reply) => {
    const { id } = requireUser(request);
    const { workspaceId } = workspaceIdParamSchema.parse(request.params);
    const file = await request.file();
    if (!file) throw new BadRequestError("No GIF file uploaded");
    const item = await gifLibraryService.uploadWorkspaceGif(id, workspaceId, file);
    return reply.status(201).send({ item });
  });

  app.patch("/workspaces/:workspaceId/gifs/:gifId", async (request) => {
    const { id } = requireUser(request);
    const { workspaceId } = workspaceIdParamSchema.parse(request.params);
    const { gifId } = request.params as { gifId: string };
    const input = updateWorkspaceGifSchema.parse(request.body);
    const item = await gifLibraryService.updateWorkspaceGif(id, workspaceId, gifId, input);
    return { item };
  });

  app.delete("/workspaces/:workspaceId/gifs/:gifId", async (request, reply) => {
    const { id } = requireUser(request);
    const { workspaceId } = workspaceIdParamSchema.parse(request.params);
    const { gifId } = request.params as { gifId: string };
    await gifLibraryService.deleteWorkspaceGif(id, workspaceId, gifId);
    return reply.status(204).send();
  });

  app.post("/workspaces/:workspaceId/gifs/:gifId/approve", async (request) => {
    const { id } = requireUser(request);
    const { workspaceId } = workspaceIdParamSchema.parse(request.params);
    const { gifId } = request.params as { gifId: string };
    const item = await gifLibraryService.approveWorkspaceGif(id, workspaceId, gifId);
    return { item };
  });

  app.get("/workspaces/:workspaceId/gifs/:gifId/file", async (request, reply) => {
    const { id } = requireUser(request);
    const { workspaceId } = workspaceIdParamSchema.parse(request.params);
    const { gifId } = request.params as { gifId: string };
    const file = await gifLibraryService.getWorkspaceGifFile(id, workspaceId, gifId);
    return reply
      .header("Content-Type", file.mimeType)
      .header("Content-Disposition", `inline; filename="${file.title ?? "gif"}"`)
      .send(file.stream);
  });

  app.get("/workspaces/:workspaceId/gifs/favorites", async (request) => {
    const { id } = requireUser(request);
    const { workspaceId } = workspaceIdParamSchema.parse(request.params);
    const favorites = await gifFavoritesService.listGifFavorites(id, workspaceId);
    return { favorites };
  });

  app.post("/workspaces/:workspaceId/gifs/favorites", async (request, reply) => {
    const { id } = requireUser(request);
    const { workspaceId } = workspaceIdParamSchema.parse(request.params);
    const input = gifFavoriteInputSchema.parse(request.body);
    const favorite = await gifFavoritesService.addGifFavorite(id, workspaceId, {
      ...input,
      gif: input.gif as import("@orrbit/shared").GifItemDTO | undefined,
    });
    return reply.status(201).send({ favorite });
  });

  app.delete("/workspaces/:workspaceId/gifs/favorites/:favoriteId", async (request, reply) => {
    const { id } = requireUser(request);
    const { workspaceId } = workspaceIdParamSchema.parse(request.params);
    const { favoriteId } = request.params as { favoriteId: string };
    await gifFavoritesService.removeGifFavorite(id, workspaceId, favoriteId);
    return reply.status(204).send();
  });

  app.get("/workspaces/:workspaceId/gifs/recent", async (request) => {
    const { id } = requireUser(request);
    const { workspaceId } = workspaceIdParamSchema.parse(request.params);
    const recent = await gifRecentService.listRecentGifs(id, workspaceId);
    return { recent };
  });
}
