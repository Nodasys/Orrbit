import type { FastifyInstance } from "fastify";
import {
  createWorkspaceInviteSchema,
  createWorkspaceSchema,
  inviteCodeParamSchema,
  updateWorkspaceFeaturesSchema,
  updateWorkspaceSchema,
  workspaceIdParamSchema,
  workspaceInviteParamsSchema,
  requestWorkspaceDeletionSchema,
  cancelWorkspaceDeletionSchema,
  transferWorkspaceOwnershipSchema,
} from "@orrbit/shared";
import { authenticate, requireUser } from "../../middlewares/authenticate.js";
import { BadRequestError } from "../../lib/errors.js";
import * as workspaceService from "./workspace.service.js";
import * as inviteService from "./invite.service.js";
import * as workspaceIconService from "./workspace-icon.service.js";
import { enforceDualRateLimit, rateLimitKey } from "../../lib/rate-limit.js";
import * as workspaceLifecycle from "../lifecycle/workspace-lifecycle.service.js";

export async function workspaceRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", authenticate);

  app.get("/workspaces", async (request, reply) => {
    const { id } = requireUser(request);
    const workspaces = await workspaceService.listWorkspaces(id);
    return reply.send({ workspaces });
  });

  app.post("/workspaces", async (request, reply) => {
    const { id } = requireUser(request);
    await enforceDualRateLimit(
      rateLimitKey("workspace-create", id),
      { limit: 3, windowSeconds: 60 },
      { limit: 10, windowSeconds: 86_400 },
      "WORKSPACE_CREATE_RATE_LIMITED",
    );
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

  app.patch("/workspaces/:workspaceId/features", async (request, reply) => {
    const { id } = requireUser(request);
    const { workspaceId } = workspaceIdParamSchema.parse(request.params);
    const input = updateWorkspaceFeaturesSchema.parse(request.body);
    const workspace = await workspaceService.updateWorkspaceFeatures(id, workspaceId, input);
    return reply.send({ workspace });
  });

  app.delete("/workspaces/:workspaceId", async (request, reply) => {
    const { id } = requireUser(request);
    const { workspaceId } = workspaceIdParamSchema.parse(request.params);
    const job = await workspaceLifecycle.requestWorkspaceDeletion(
      id,
      workspaceId,
      requestWorkspaceDeletionSchema.parse(request.body),
    );
    return reply.status(202).send({ job });
  });

  app.post("/workspaces/:workspaceId/deletion/cancel", async (request, reply) => {
    const { id } = requireUser(request);
    const { workspaceId } = workspaceIdParamSchema.parse(request.params);
    const { password } = cancelWorkspaceDeletionSchema.parse(request.body);
    await workspaceLifecycle.cancelWorkspaceDeletion(id, workspaceId, password);
    return reply.status(204).send();
  });

  app.post("/workspaces/:workspaceId/ownership/transfer", async (request, reply) => {
    const { id } = requireUser(request);
    const { workspaceId } = workspaceIdParamSchema.parse(request.params);
    await workspaceLifecycle.transferWorkspaceOwnership(
      id,
      workspaceId,
      transferWorkspaceOwnershipSchema.parse(request.body),
    );
    return reply.status(204).send();
  });

  app.post("/workspaces/:workspaceId/icon", async (request, reply) => {
    const { id } = requireUser(request);
    const { workspaceId } = workspaceIdParamSchema.parse(request.params);
    const file = await request.file();
    if (!file) throw new BadRequestError("No icon file uploaded");
    const workspace = await workspaceIconService.uploadWorkspaceIcon(id, workspaceId, file);
    return reply.send({ workspace });
  });

  app.delete("/workspaces/:workspaceId/icon", async (request, reply) => {
    const { id } = requireUser(request);
    const { workspaceId } = workspaceIdParamSchema.parse(request.params);
    const workspace = await workspaceIconService.removeWorkspaceIcon(id, workspaceId);
    return reply.send({ workspace });
  });

  app.get("/workspaces/:workspaceId/invites", async (request) => {
    const { id } = requireUser(request);
    const { workspaceId } = workspaceIdParamSchema.parse(request.params);
    const invites = await inviteService.listInvites(id, workspaceId);
    return { invites };
  });

  app.post("/workspaces/:workspaceId/invites", async (request, reply) => {
    const { id } = requireUser(request);
    await enforceDualRateLimit(
      rateLimitKey("invite-create", id),
      { limit: 5, windowSeconds: 60 },
      { limit: 30, windowSeconds: 3_600 },
      "INVITE_CREATE_RATE_LIMITED",
    );
    const { workspaceId } = workspaceIdParamSchema.parse(request.params);
    const invite = await inviteService.createInvite(
      id,
      workspaceId,
      createWorkspaceInviteSchema.parse(request.body),
    );
    return reply.status(201).send({ invite });
  });

  app.delete("/workspaces/:workspaceId/invites/:inviteId", async (request, reply) => {
    const { id } = requireUser(request);
    const { workspaceId, inviteId } = workspaceInviteParamsSchema.parse(request.params);
    await inviteService.revokeInvite(id, workspaceId, inviteId);
    return reply.status(204).send();
  });

  app.get("/invites/:code", async (request) => {
    await enforceDualRateLimit(
      rateLimitKey("invite-preview", request.ip),
      { limit: 15, windowSeconds: 60 },
      { limit: 100, windowSeconds: 3_600 },
      "INVITE_LOOKUP_RATE_LIMITED",
    );
    const { code } = inviteCodeParamSchema.parse(request.params);
    const invite = await inviteService.getInvitePreview(code);
    return { invite };
  });

  app.post("/invites/:code/accept", async (request) => {
    const { id } = requireUser(request);
    await enforceDualRateLimit(
      rateLimitKey("invite-accept", `${request.ip}:${id}`),
      { limit: 5, windowSeconds: 60 },
      { limit: 20, windowSeconds: 3_600 },
      "INVITE_ACCEPT_RATE_LIMITED",
    );
    const { code } = inviteCodeParamSchema.parse(request.params);
    const result = await inviteService.acceptInvite(id, code);
    return result;
  });
}
