import type { FastifyInstance } from "fastify";
import {
  channelIdParamSchema,
  createGifMessageSchema,
  createMessageSchema,
  listMessagesQuerySchema,
  listThreadRepliesQuerySchema,
  messageIdParamSchema,
  toggleReactionSchema,
  updateMessageSchema,
  workspaceIdParamSchema,
} from "@orrbit/shared";
import { authenticate, requireUser } from "../../middlewares/authenticate.js";
import * as messageService from "./message.service.js";
import * as reactionService from "./reaction.service.js";
import { listUserEmojiUsage } from "./emoji-usage.service.js";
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

  app.get("/messages/:messageId/replies", async (request, reply) => {
    const { id } = requireUser(request);
    const { messageId } = messageIdParamSchema.parse(request.params);
    const query = listThreadRepliesQuerySchema.parse(request.query);
    const page = await messageService.listThreadReplies(id, messageId, query);
    return reply.send(page);
  });

  app.get("/messages/:messageId/thread", async (request, reply) => {
    const { id } = requireUser(request);
    const { messageId } = messageIdParamSchema.parse(request.params);
    const message = await messageService.getThreadRootMessage(id, messageId);
    return reply.send({ message });
  });

  app.get("/messages/:messageId/reactions", async (request, reply) => {
    const { id } = requireUser(request);
    const { messageId } = messageIdParamSchema.parse(request.params);
    const result = await reactionService.listMessageReactions(id, messageId);
    return reply.send(result);
  });

  app.post("/messages/:messageId/reactions", async (request, reply) => {
    const { id } = requireUser(request);
    const { messageId } = messageIdParamSchema.parse(request.params);
    const input = toggleReactionSchema.parse(request.body);
    const result = await reactionService.toggleMessageReaction(id, messageId, input.emoji);
    return reply.send(result);
  });

  app.get("/users/me/emoji-usage", async (request, reply) => {
    const { id } = requireUser(request);
    const usage = await listUserEmojiUsage(id);
    return reply.send({ usage });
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
