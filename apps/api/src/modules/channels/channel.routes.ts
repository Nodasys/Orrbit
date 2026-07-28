import type { FastifyInstance } from "fastify";
import {
  channelIdParamSchema,
  createChannelSchema,
  updateChannelSchema,
  channelPermissionOverrideSchema,
  workspaceIdParamSchema,
} from "@orrbit/shared";
import { authenticate, requireUser } from "../../middlewares/authenticate.js";
import * as channelService from "./channel.service.js";

export async function channelRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", authenticate);

  app.get("/workspaces/:workspaceId/channels", async (request, reply) => {
    const { id } = requireUser(request);
    const { workspaceId } = workspaceIdParamSchema.parse(request.params);
    const channels = await channelService.listChannels(id, workspaceId);
    return reply.send({ channels });
  });

  app.post("/workspaces/:workspaceId/channels", async (request, reply) => {
    const { id } = requireUser(request);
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
