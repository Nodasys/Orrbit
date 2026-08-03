import {
  channelIdParamSchema,
  channelCategoryIdParamSchema,
  channelCategorySchema,
  channelPermissionOverrideSchema,
  createChannelSchema,
  updateChannelSchema,
  workspaceIdParamSchema,
} from "@orrbit/shared";
import type { FastifyInstance } from "fastify";
import { enforceDualRateLimit, rateLimitKey } from "../../lib/rate-limit.js";
import { authenticate, requireUser } from "../../middlewares/authenticate.js";
import * as channelService from "./channel.service.js";
import * as categoryService from "./channel-category.service.js";

export async function channelRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", authenticate);

  app.get("/workspaces/:workspaceId/channels", async (request, reply) => {
    const { id } = requireUser(request);
    const { workspaceId } = workspaceIdParamSchema.parse(request.params);
    const channels = await channelService.listChannels(id, workspaceId);
    return reply.send({ channels });
  });

  app.get("/workspaces/:workspaceId/channel-categories", async (request) => {
    const { workspaceId } = workspaceIdParamSchema.parse(request.params);
    return {
      categories: await categoryService.listChannelCategories(requireUser(request).id, workspaceId),
    };
  });

  app.post("/workspaces/:workspaceId/channel-categories", async (request, reply) => {
    const { workspaceId } = workspaceIdParamSchema.parse(request.params);
    const category = await categoryService.createChannelCategory(
      requireUser(request).id,
      workspaceId,
      channelCategorySchema.parse(request.body),
    );
    return reply.status(201).send({ category });
  });

  app.patch("/channel-categories/:categoryId", async (request) => {
    const { categoryId } = channelCategoryIdParamSchema.parse(request.params);
    return {
      category: await categoryService.updateChannelCategory(
        requireUser(request).id,
        categoryId,
        channelCategorySchema.parse(request.body),
      ),
    };
  });

  app.delete("/channel-categories/:categoryId", async (request, reply) => {
    const { categoryId } = channelCategoryIdParamSchema.parse(request.params);
    await categoryService.deleteChannelCategory(requireUser(request).id, categoryId);
    return reply.status(204).send();
  });

  app.post("/workspaces/:workspaceId/channels", async (request, reply) => {
    const { id } = requireUser(request);
    await enforceDualRateLimit(
      rateLimitKey("channel-create", id),
      { limit: 5, windowSeconds: 60 },
      { limit: 30, windowSeconds: 3_600 },
      "CHANNEL_CREATE_RATE_LIMITED",
    );
    const { workspaceId } = workspaceIdParamSchema.parse(request.params);
    const input = createChannelSchema.parse(request.body);
    const channel = await channelService.createChannel(id, workspaceId, input);
    return reply.status(201).send({ channel });
  });

  app.get("/channels/:channelId", async (request, reply) => {
    const { id } = requireUser(request);
    const { channelId } = channelIdParamSchema.parse(request.params);
    const channel = await channelService.getChannel(id, channelId);
    return reply.send({ channel });
  });

  app.patch("/channels/:channelId", async (request, reply) => {
    const { id } = requireUser(request);
    const { channelId } = channelIdParamSchema.parse(request.params);
    const channel = await channelService.updateChannel(
      id,
      channelId,
      updateChannelSchema.parse(request.body),
    );
    return reply.send({ channel });
  });

  app.delete("/channels/:channelId", async (request, reply) => {
    const { id } = requireUser(request);
    const { channelId } = channelIdParamSchema.parse(request.params);
    await channelService.deleteChannel(id, channelId);
    return reply.status(204).send();
  });

  app.put("/channels/:channelId/permissions", async (request) => {
    const { id } = requireUser(request);
    const { channelId } = channelIdParamSchema.parse(request.params);
    return {
      override: await channelService.setChannelPermissionOverride(
        id,
        channelId,
        channelPermissionOverrideSchema.parse(request.body),
      ),
    };
  });
}
