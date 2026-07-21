import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { authenticate, requireUser } from "../../middlewares/authenticate.js";
import * as profileService from "./profile.service.js";

const profileParams = z.object({ userId: z.string().uuid() });
const profileQuery = z.object({
  workspaceId: z.string().uuid().optional(),
});

export async function profileRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", authenticate);

  app.get("/users/:userId/profile", async (request) => {
    const { userId } = profileParams.parse(request.params);
    const query = profileQuery.parse(request.query);
    const profile = await profileService.getCompactProfile(requireUser(request).id, userId, {
      workspaceId: query.workspaceId ?? null,
    });
    return { profile };
  });

  app.get("/users/:userId/profile/full", async (request) => {
    const { userId } = profileParams.parse(request.params);
    const query = profileQuery.parse(request.query);
    const profile = await profileService.getFullProfile(requireUser(request).id, userId, {
      workspaceId: query.workspaceId ?? null,
    });
    return { profile };
  });
}
