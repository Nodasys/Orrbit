import type { FastifyInstance } from "fastify";
import {
  channelDraftSchema,
  createScheduledMessageSchema,
  listScheduledMessagesQuerySchema,
  openTemporaryMediaSchema,
  updateScheduledMessageSchema,
} from "@orrbit/shared";
import { authenticate, requireUser } from "../../middlewares/authenticate.js";
import { getComposerCapabilities } from "./capabilities.service.js";
import {
  cancelScheduledMessage,
  createScheduledMessage,
  listScheduledMessages,
  sendScheduledMessageNow,
  updateScheduledMessage,
} from "./scheduled.service.js";
import { getChannelDraft, upsertChannelDraft } from "./draft.service.js";
import { openTemporaryMedia } from "./temporary.service.js";

export async function composerRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", authenticate);

  app.get("/composer/capabilities", async () => {
    return { capabilities: getComposerCapabilities() };
  });

  app.get("/composer/scheduled", async (request) => {
    const user = requireUser(request);
    const query = listScheduledMessagesQuerySchema.parse(request.query);
    const items = await listScheduledMessages(user.id, query);
    return { scheduled: items };
  });

  app.post("/composer/scheduled", async (request, reply) => {
    const user = requireUser(request);
    const input = createScheduledMessageSchema.parse(request.body);
    const scheduled = await createScheduledMessage(user.id, input);
    return reply.status(201).send({ scheduled });
  });

  app.patch("/composer/scheduled/:id", async (request) => {
    const user = requireUser(request);
    const { id } = request.params as { id: string };
    const input = updateScheduledMessageSchema.parse(request.body);
    const scheduled = await updateScheduledMessage(user.id, id, input);
    return { scheduled };
  });

  app.post("/composer/scheduled/:id/cancel", async (request) => {
    const user = requireUser(request);
    const { id } = request.params as { id: string };
    const scheduled = await cancelScheduledMessage(user.id, id);
    return { scheduled };
  });

  app.post("/composer/scheduled/:id/send-now", async (request) => {
    const user = requireUser(request);
    const { id } = request.params as { id: string };
    const scheduled = await sendScheduledMessageNow(user.id, id);
    return { scheduled };
  });

  app.get("/channels/:channelId/drafts", async (request) => {
    const user = requireUser(request);
    const { channelId } = request.params as { channelId: string };
    const draftKey =
      typeof (request.query as { draftKey?: string }).draftKey === "string"
        ? (request.query as { draftKey: string }).draftKey
        : "main";
    const draft = await getChannelDraft(user.id, channelId, draftKey);
    return { draft };
  });

  app.put("/channels/:channelId/drafts", async (request) => {
    const user = requireUser(request);
    const { channelId } = request.params as { channelId: string };
    const input = channelDraftSchema.parse(request.body);
    const draft = await upsertChannelDraft(user.id, channelId, input);
    return { draft };
  });

  app.post("/composer/temporary/:policyId/open", async (request) => {
    const user = requireUser(request);
    const { policyId } = request.params as { policyId: string };
    const body = openTemporaryMediaSchema.parse(request.body ?? {});
    const result = await openTemporaryMedia(user.id, policyId, body.sessionId);
    return result;
  });
}
