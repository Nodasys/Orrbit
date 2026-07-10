import type { FastifyInstance } from "fastify";
import {
  channelIdParamSchema,
  createGifMessageSchema,
  createMessageSchema,
  listMessagesQuerySchema,
  messageIdParamSchema,
  updateMessageSchema,
  workspaceIdParamSchema,
} from "@orrbit/shared";
import { authenticate, requireUser } from "../../middlewares/authenticate.js";
import * as messageService from "./message.service.js";
import { listMentionsForUser } from "./mention.service.js";

export async function messageRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", authenticate);

  app.get("/channels/:channelId/messages", async (request, reply) => {
    const { id } = requireUser(request);
    const { channelId } = channelIdParamSchema.parse(request.params);
    const query = listMessagesQuerySchema.parse(request.query);
    const page = await messageService.listMessages(id, channelId, query);
    return reply.send(page);
  });

  app.post("/channels/:channelId/messages", async (request, reply) => {
    const { id } = requireUser(request);
    const { channelId } = channelIdParamSchema.parse(request.params);
    const input = createMessageSchema.parse(request.body);
    const message = await messageService.createMessage(id, channelId, input);
    return reply.status(201).send({ message });
  });

  app.post("/channels/:channelId/messages/gif", async (request, reply) => {
    const { id } = requireUser(request);
    const { channelId } = channelIdParamSchema.parse(request.params);
    const input = createGifMessageSchema.parse(request.body);
    const message = await messageService.createGifMessage(id, channelId, input);
    return reply.status(201).send({ message });
  });

  app.patch("/messages/:messageId", async (request, reply) => {
    const { id } = requireUser(request);
    const { messageId } = messageIdParamSchema.parse(request.params);
    const input = updateMessageSchema.parse(request.body);
    const message = await messageService.updateMessage(id, messageId, input);
    return reply.send({ message });
  });

  app.delete("/messages/:messageId", async (request, reply) => {
    const { id } = requireUser(request);
    const { messageId } = messageIdParamSchema.parse(request.params);
    await messageService.deleteMessage(id, messageId);
    return reply.status(204).send();
  });

  app.get("/workspaces/:workspaceId/mentions", async (request, reply) => {
    const { id } = requireUser(request);
    const { workspaceId } = workspaceIdParamSchema.parse(request.params);
    const messages = await listMentionsForUser(id, workspaceId);
    return reply.send({ messages });
  });
}
