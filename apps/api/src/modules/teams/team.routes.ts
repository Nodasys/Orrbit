import type { FastifyInstance } from "fastify";
import {
  createTeamSchema,
  workspaceResourceParamsSchema,
} from "@orrbit/shared";
import { authenticate, requireUser } from "../../middlewares/authenticate.js";
import * as teamService from "./team.service.js";

export async function teamRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", authenticate);

  app.get("/workspaces/:workspaceId/teams", async (request, reply) => {
    const { id } = requireUser(request);
    const { workspaceId } = workspaceResourceParamsSchema.parse(request.params);
    return reply.send({ teams: await teamService.listTeams(id, workspaceId) });
  });

  app.post("/workspaces/:workspaceId/teams", async (request, reply) => {
    const { id } = requireUser(request);
    const { workspaceId } = workspaceResourceParamsSchema.parse(request.params);
    const input = createTeamSchema.parse(request.body);
    const team = await teamService.createTeam(id, workspaceId, input);
    return reply.status(201).send({ team });
  });
}
