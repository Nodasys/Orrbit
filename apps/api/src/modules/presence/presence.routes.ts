import {
  listeningActivitySchema,
  listeningArtworkIdSchema,
  listeningLookupSchema,
  updateUserPresenceSchema,
} from "@orrbit/shared";
import type { FastifyInstance } from "fastify";
import { NotFoundError } from "../../lib/errors.js";
import { enforceRateLimit, rateLimitKey } from "../../lib/rate-limit.js";
import { authenticate, requireUser } from "../../middlewares/authenticate.js";
import * as listeningService from "./listening.service.js";
import * as presenceService from "./presence.service.js";

export async function presenceRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", authenticate);

  app.patch("/users/me/presence", async (request) => {
    const input = updateUserPresenceSchema.parse(request.body);
    const presence = await presenceService.updateUserPresence(
      requireUser(request).id,
      input.status,
    );
    return { presence };
  });

  app.get("/users/me/presence", async (request) => {
    const presence = await presenceService.getUserPresence(requireUser(request).id);
    return { presence };
  });

  app.put("/users/me/listening", async (request) => {
    const user = requireUser(request);
    await enforceRateLimit(
      rateLimitKey("listening-set", user.id),
      // Pause, play and skip each send an update straight away.
      90,
      60,
      "LISTENING_RATE_LIMITED",
    );
    const input = listeningActivitySchema.parse(request.body);
    return { listening: await listeningService.setListening(user.id, input) };
  });

  app.delete("/users/me/listening", async (request, reply) => {
    const user = requireUser(request);
    await enforceRateLimit(
      rateLimitKey("listening-set", user.id),
      90,
      60,
      "LISTENING_RATE_LIMITED",
    );
    await listeningService.clearListening(user.id);
    reply.code(204);
  });

  app.get("/users/listening/artwork/:id", async (request, reply) => {
    const user = requireUser(request);
    await enforceRateLimit(
      rateLimitKey("listening-artwork", user.id),
      240,
      60,
      "LISTENING_RATE_LIMITED",
    );
    const id = listeningArtworkIdSchema.parse((request.params as { id?: unknown }).id);
    const artwork = await listeningService.getListeningArtwork(id);
    if (!artwork) throw new NotFoundError("Cover not found");
    // Content-addressed: the same id is always the same picture.
    reply.header("Cache-Control", "private, max-age=86400, immutable");
    return { artwork };
  });

  app.post("/users/listening/lookup", async (request) => {
    const user = requireUser(request);
    await enforceRateLimit(
      rateLimitKey("listening-lookup", user.id),
      60,
      60,
      "LISTENING_RATE_LIMITED",
    );
    const { userIds } = listeningLookupSchema.parse(request.body);
    return { listening: await listeningService.lookupListening(user.id, userIds) };
  });
}
