import {
  createFeedbackSchema,
  feedbackIdParamSchema,
  feedbackInboxQuerySchema,
  listIdeasQuerySchema,
  updateFeedbackSchema,
} from "@orrbit/shared";
import type { FastifyInstance } from "fastify";
import { enforceDualRateLimit, enforceRateLimit, rateLimitKey } from "../../lib/rate-limit.js";
import { authenticate, requireUser } from "../../middlewares/authenticate.js";
import * as feedbackService from "./feedback.service.js";

export async function feedbackRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", authenticate);

  app.post("/feedback", async (request, reply) => {
    const user = requireUser(request);
    await enforceDualRateLimit(
      rateLimitKey("feedback-create", user.id),
      { limit: 5, windowSeconds: 10 * 60 },
      { limit: 30, windowSeconds: 24 * 60 * 60 },
      "FEEDBACK_RATE_LIMITED",
    );
    const body = createFeedbackSchema.parse(request.body);
    reply.code(201);
    return { feedback: await feedbackService.createFeedback(user.id, body) };
  });

  app.get("/feedback/ideas", async (request) => {
    const user = requireUser(request);
    const query = listIdeasQuerySchema.parse(request.query ?? {});
    return { items: await feedbackService.listIdeas(user.id, query) };
  });

  app.get("/feedback/mine", async (request) => ({
    items: await feedbackService.listMine(requireUser(request).id),
  }));

  app.get("/feedback/access", async (request) => ({
    canTriage: await feedbackService.canTriageFeedback(requireUser(request).id),
  }));

  app.get("/feedback/inbox", async (request) => {
    const user = requireUser(request);
    const query = feedbackInboxQuerySchema.parse(request.query ?? {});
    return { items: await feedbackService.listInbox(user.id, query) };
  });

  app.put("/feedback/:feedbackId/vote", async (request) => {
    const user = requireUser(request);
    await enforceRateLimit(rateLimitKey("feedback-vote", user.id), 60, 60, "FEEDBACK_RATE_LIMITED");
    const { feedbackId } = feedbackIdParamSchema.parse(request.params);
    return { feedback: await feedbackService.setVote(user.id, feedbackId, true) };
  });

  app.delete("/feedback/:feedbackId/vote", async (request) => {
    const user = requireUser(request);
    await enforceRateLimit(rateLimitKey("feedback-vote", user.id), 60, 60, "FEEDBACK_RATE_LIMITED");
    const { feedbackId } = feedbackIdParamSchema.parse(request.params);
    return { feedback: await feedbackService.setVote(user.id, feedbackId, false) };
  });

  app.patch("/feedback/:feedbackId", async (request) => {
    const user = requireUser(request);
    const { feedbackId } = feedbackIdParamSchema.parse(request.params);
    const body = updateFeedbackSchema.parse(request.body);
    return { feedback: await feedbackService.updateFeedback(user.id, feedbackId, body) };
  });

  app.delete("/feedback/:feedbackId", async (request, reply) => {
    const user = requireUser(request);
    const { feedbackId } = feedbackIdParamSchema.parse(request.params);
    await feedbackService.deleteFeedback(user.id, feedbackId);
    reply.code(204);
    return null;
  });
}
