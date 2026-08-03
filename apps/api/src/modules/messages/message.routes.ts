import {
  channelIdParamSchema,
  createGifMessageSchema,
  createMessageSchema,
  forwardChannelMessagesSchema,
  listMessagesQuerySchema,
  listThreadRepliesQuerySchema,
  messageIdParamSchema,
  saveChannelMessageSchema,
  toggleReactionSchema,
  updateMessageSchema,
  workspaceIdParamSchema,
} from "@orrbit/shared";
import type { FastifyInstance } from "fastify";
import { enforceDualRateLimit, rateLimitKey } from "../../lib/rate-limit.js";
import { authenticate, requireUser } from "../../middlewares/authenticate.js";
import { listUserEmojiUsage } from "./emoji-usage.service.js";
import * as forwardService from "./forward.service.js";
import { listMentionsForUser } from "./mention.service.js";
import * as messageService from "./message.service.js";
import * as pinService from "./pin.service.js";
import * as reactionService from "./reaction.service.js";
import * as revisionService from "./revision.service.js";
import * as savedService from "./saved.service.js";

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
    await enforceDualRateLimit(
      rateLimitKey("message-gif", id),
      { limit: 10, windowSeconds: 10 },
      { limit: 80, windowSeconds: 300 },
      "MESSAGE_RATE_LIMITED",
    );
    const { channelId } = channelIdParamSchema.parse(request.params);
    const input = createGifMessageSchema.parse(request.body);
    const message = await messageService.createGifMessage(id, channelId, input);
    return reply.status(201).send({ message });
  });

  app.get("/channels/:channelId/pins", async (request, reply) => {
    const { id } = requireUser(request);
    const { channelId } = channelIdParamSchema.parse(request.params);
    return reply.send({ pins: await pinService.listPinnedMessages(id, channelId) });
  });

  app.post("/messages/forward", async (request, reply) => {
    const { id } = requireUser(request);
    const body = forwardChannelMessagesSchema.parse(request.body);
    return reply.send(await forwardService.forwardChannelMessages(id, body));
  });

  app.get("/messages/saved", async (request, reply) => {
    const { id } = requireUser(request);
    return reply.send({ saved: await savedService.listSavedMessages(id) });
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

  app.get("/messages/:messageId/revisions", async (request, reply) => {
    const { id } = requireUser(request);
    const { messageId } = messageIdParamSchema.parse(request.params);
    return reply.send({
      revisions: await revisionService.listRevisions(id, messageId),
    });
  });

  app.get("/messages/:messageId/reactions", async (request, reply) => {
    const { id } = requireUser(request);
    const { messageId } = messageIdParamSchema.parse(request.params);
    const result = await reactionService.listMessageReactions(id, messageId);
    return reply.send(result);
  });

  app.post("/messages/:messageId/reactions", async (request, reply) => {
    const { id } = requireUser(request);
    await enforceDualRateLimit(
      rateLimitKey("reaction", id),
      { limit: 30, windowSeconds: 10 },
      { limit: 300, windowSeconds: 300 },
      "REACTION_RATE_LIMITED",
    );
    const { messageId } = messageIdParamSchema.parse(request.params);
    const input = toggleReactionSchema.parse(request.body);
    const result = await reactionService.toggleMessageReaction(
      id,
      messageId,
      input.emoji,
      input.active,
    );
    return reply.send(result);
  });

  app.post("/messages/:messageId/pin", async (request, reply) => {
    const { id } = requireUser(request);
    const { messageId } = messageIdParamSchema.parse(request.params);
    return reply.send(await pinService.pinMessage(id, messageId));
  });

  app.delete("/messages/:messageId/pin", async (request, reply) => {
    const { id } = requireUser(request);
    const { messageId } = messageIdParamSchema.parse(request.params);
    await pinService.unpinMessage(id, messageId);
    return reply.send({ ok: true });
  });

  app.post("/messages/:messageId/save", async (request, reply) => {
    const { id } = requireUser(request);
    const { messageId } = messageIdParamSchema.parse(request.params);
    const body = saveChannelMessageSchema.parse(request.body ?? {});
    return reply.send(await savedService.saveMessage(id, messageId, body.note));
  });

  app.delete("/messages/:messageId/save", async (request, reply) => {
    const { id } = requireUser(request);
    const { messageId } = messageIdParamSchema.parse(request.params);
    await savedService.unsaveMessage(id, messageId);
    return reply.send({ ok: true });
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
