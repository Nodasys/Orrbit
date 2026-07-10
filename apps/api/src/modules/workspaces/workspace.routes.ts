import type { FastifyInstance } from "fastify";
import {
  createWorkspaceSchema,
  updateWorkspaceSchema,
  workspaceIdParamSchema,
} from "@orrbit/shared";
import { authenticate, requireUser } from "../../middlewares/authenticate.js";
import * as workspaceService from "./workspace.service.js";

export async function workspaceRoutes(app: FastifyInstance): Promise<void> {
  // All workspace routes require authentication.
  app.addHook("preHandler", authenticate);

  app.get("/workspaces", async (request, reply) => {
    const { id } = requireUser(request);
    const workspaces = await workspaceService.listWorkspaces(id);
    return reply.send({ workspaces });
  });

  app.post("/workspaces", async (request, reply) => {
    const { id } = requireUser(request);
    const input = createWorkspaceSchema.parse(request.body);
    const workspace = await workspaceService.createWorkspace(id, input);
    return reply.status(201).send({ workspace });
  });

  app.get("/workspaces/:workspaceId", async (request, reply) => {
    const { id } = requireUser(request);
    const { workspaceId } = workspaceIdParamSchema.parse(request.params);
    const workspace = await workspaceService.getWorkspace(id, workspaceId);
    return reply.send({ workspace });
  });

  app.patch("/workspaces/:workspaceId", async (request, reply) => {
    const { id } = requireUser(request);
    const { workspaceId } = workspaceIdParamSchema.parse(request.params);
    const input = updateWorkspaceSchema.parse(request.body);
    const workspace = await workspaceService.updateWorkspace(id, workspaceId, input);
    return reply.send({ workspace });
  });

  app.delete("/workspaces/:workspaceId", async (request, reply) => {
    const { id } = requireUser(request);
    const { workspaceId } = workspaceIdParamSchema.parse(request.params);
    await workspaceService.deleteWorkspace(id, workspaceId);
    return reply.status(204).send();
  });
}
