import { workspaceIdParamSchema } from "@orrbit/shared";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireUser } from "../../middlewares/authenticate.js";
import * as webhookService from "./webhook.service.js";
import { createOutgoingWebhookSchema, updateOutgoingWebhookSchema } from "./webhook-payload.js";

const webhookParamsSchema = workspaceIdParamSchema.extend({
  webhookId: z.string().uuid(),
});

export function registerOutgoingWebhookRoutes(app: FastifyInstance): void {
  app.get("/workspaces/:workspaceId/outgoing-webhooks", async (request) => {
    const { workspaceId } = workspaceIdParamSchema.parse(request.params);
    return {
      webhooks: await webhookService.listOutgoingWebhooks(requireUser(request).id, workspaceId),
    };
  });

  app.post("/workspaces/:workspaceId/outgoing-webhooks", async (request, reply) => {
    const { workspaceId } = workspaceIdParamSchema.parse(request.params);
    const webhook = await webhookService.createOutgoingWebhook(
      requireUser(request).id,
      workspaceId,
      createOutgoingWebhookSchema.parse(request.body),
    );
    return reply.status(201).send({ webhook });
  });

  app.patch("/workspaces/:workspaceId/outgoing-webhooks/:webhookId", async (request) => {
    const { workspaceId, webhookId } = webhookParamsSchema.parse(request.params);
    const webhook = await webhookService.updateOutgoingWebhook(
      requireUser(request).id,
      workspaceId,
      webhookId,
      updateOutgoingWebhookSchema.parse(request.body),
    );
    return { webhook };
  });

  app.delete("/workspaces/:workspaceId/outgoing-webhooks/:webhookId", async (request, reply) => {
    const { workspaceId, webhookId } = webhookParamsSchema.parse(request.params);
    await webhookService.deleteOutgoingWebhook(requireUser(request).id, workspaceId, webhookId);
    return reply.status(204).send();
  });

  app.post("/workspaces/:workspaceId/outgoing-webhooks/:webhookId/test", async (request) => {
    const { workspaceId, webhookId } = webhookParamsSchema.parse(request.params);
    return webhookService.testOutgoingWebhook(requireUser(request).id, workspaceId, webhookId);
  });

  app.post("/workspaces/:workspaceId/outgoing-webhooks/:webhookId/announce", async (request) => {
    const { workspaceId, webhookId } = webhookParamsSchema.parse(request.params);
    return webhookService.announceOutgoingWebhook(requireUser(request).id, workspaceId, webhookId);
  });
}
