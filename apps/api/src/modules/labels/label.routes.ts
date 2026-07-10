import type { FastifyInstance } from "fastify";
import {
  createLabelSchema,
  workspaceResourceParamsSchema,
} from "@orrbit/shared";
import { authenticate, requireUser } from "../../middlewares/authenticate.js";
import * as labelService from "./label.service.js";

export async function labelRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", authenticate);

  app.get("/workspaces/:workspaceId/labels", async (request, reply) => {
    const { id } = requireUser(request);
    const { workspaceId } = workspaceResourceParamsSchema.parse(request.params);
    return reply.send({ labels: await labelService.listLabels(id, workspaceId) });
  });

  app.post("/workspaces/:workspaceId/labels", async (request, reply) => {
    const { id } = requireUser(request);
    const { workspaceId } = workspaceResourceParamsSchema.parse(request.params);
    const input = createLabelSchema.parse(request.body);
    const label = await labelService.createLabel(id, workspaceId, input);
    return reply.status(201).send({ label });
  });
}
