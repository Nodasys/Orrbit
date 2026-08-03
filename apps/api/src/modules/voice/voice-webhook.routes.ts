import type { FastifyInstance } from "fastify";
import { UnauthorizedError } from "../../lib/errors.js";
import { handleVoiceWebhook, parseVoiceWebhook } from "./voice-webhook.service.js";

export async function voiceWebhookRoutes(app: FastifyInstance): Promise<void> {
  app.post("/voice/webhook", async (request, reply) => {
    if (typeof request.body !== "string") throw new UnauthorizedError("Invalid webhook body");
    const event = await (async () => {
      try {
        return await parseVoiceWebhook(request.body as string, request.headers.authorization);
      } catch {
        throw new UnauthorizedError("Invalid LiveKit webhook signature");
      }
    })();
    await handleVoiceWebhook(event);
    return reply.status(204).send();
  });
}
