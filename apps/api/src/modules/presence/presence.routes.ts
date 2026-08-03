import { updateUserPresenceSchema } from "@orrbit/shared";
import type { FastifyInstance } from "fastify";
import { authenticate, requireUser } from "../../middlewares/authenticate.js";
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
}
