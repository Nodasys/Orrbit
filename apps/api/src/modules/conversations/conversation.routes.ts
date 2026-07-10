import type { FastifyInstance } from "fastify";
import {
  addConversationLabelSchema,
  assignConversationSchema,
  conversationIdParamSchema,
  conversationLabelParamsSchema,
  createConversationMessageSchema,
  createConversationSchema,
  listConversationMessagesQuerySchema,
  listConversationsQuerySchema,
  updateConversationPrioritySchema,
  updateConversationSchema,
  updateConversationStatusSchema,
} from "@orrbit/shared";
import { authenticate, requireUser } from "../../middlewares/authenticate.js";
import * as conversationService from "./conversation.service.js";

export async function conversationRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", authenticate);

  app.get("/conversations", async (request, reply) => {
    const { id } = requireUser(request);
    const query = listConversationsQuerySchema.parse(request.query);
    return reply.send(await conversationService.listConversations(id, query));
  });

  app.post("/conversations", async (request, reply) => {
    const { id } = requireUser(request);
    const input = createConversationSchema.parse(request.body);
    const conversation = await conversationService.createConversation(id, input);
    return reply.status(201).send({ conversation });
  });

  app.get("/conversations/:conversationId", async (request, reply) => {
    const { id } = requireUser(request);
    const { conversationId } = conversationIdParamSchema.parse(request.params);
    const query = listConversationMessagesQuerySchema.parse(request.query);
    return reply.send(
      await conversationService.getConversation(id, conversationId, query),
    );
  });

  app.patch("/conversations/:conversationId", async (request, reply) => {
    const { id } = requireUser(request);
    const { conversationId } = conversationIdParamSchema.parse(request.params);
    const input = updateConversationSchema.parse(request.body);
    const conversation = await conversationService.updateConversation(
      id,
      conversationId,
      input,
    );
    return reply.send({ conversation });
  });

  app.post(
    "/conversations/:conversationId/messages",
    async (request, reply) => {
      const { id } = requireUser(request);
      const { conversationId } = conversationIdParamSchema.parse(request.params);
      const input = createConversationMessageSchema.parse(request.body);
      const message = await conversationService.createConversationMessage(
        id,
        conversationId,
        input,
      );
      return reply.status(201).send({ message });
    },
  );

  app.patch(
    "/conversations/:conversationId/assign",
    async (request, reply) => {
      const { id } = requireUser(request);
      const { conversationId } = conversationIdParamSchema.parse(request.params);
      const input = assignConversationSchema.parse(request.body);
      const conversation = await conversationService.assignConversation(
        id,
        conversationId,
        input,
      );
      return reply.send({ conversation });
    },
  );

  app.patch(
    "/conversations/:conversationId/status",
    async (request, reply) => {
      const { id } = requireUser(request);
      const { conversationId } = conversationIdParamSchema.parse(request.params);
      const input = updateConversationStatusSchema.parse(request.body);
      const conversation = await conversationService.updateConversationStatus(
        id,
        conversationId,
        input,
      );
      return reply.send({ conversation });
    },
  );

  app.patch(
    "/conversations/:conversationId/priority",
    async (request, reply) => {
      const { id } = requireUser(request);
      const { conversationId } = conversationIdParamSchema.parse(request.params);
      const input = updateConversationPrioritySchema.parse(request.body);
      const conversation = await conversationService.updateConversationPriority(
        id,
        conversationId,
        input,
      );
      return reply.send({ conversation });
    },
  );

  app.post(
    "/conversations/:conversationId/labels",
    async (request, reply) => {
      const { id } = requireUser(request);
      const { conversationId } = conversationIdParamSchema.parse(request.params);
      const input = addConversationLabelSchema.parse(request.body);
      const conversation = await conversationService.addConversationLabel(
        id,
        conversationId,
        input,
      );
      return reply.status(201).send({ conversation });
    },
  );

  app.delete(
    "/conversations/:conversationId/labels/:labelId",
    async (request, reply) => {
      const { id } = requireUser(request);
      const { conversationId, labelId } =
        conversationLabelParamsSchema.parse(request.params);
      const conversation = await conversationService.removeConversationLabel(
        id,
        conversationId,
        labelId,
      );
      return reply.send({ conversation });
    },
  );
}
