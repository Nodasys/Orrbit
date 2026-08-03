import { workspaceIdParamSchema, workspaceSearchQuerySchema } from "@orrbit/shared";
import type { FastifyInstance } from "fastify";
import { authenticate, requireUser } from "../../middlewares/authenticate.js";
import { searchWorkspace } from "./search.service.js";

export async function searchRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", authenticate);

  app.get("/workspaces/:workspaceId/search", async (request) => {
    const { id } = requireUser(request);
    const { workspaceId } = workspaceIdParamSchema.parse(request.params);
    const query = workspaceSearchQuerySchema.parse(request.query);
    return searchWorkspace(id, workspaceId, query);
  });
}
