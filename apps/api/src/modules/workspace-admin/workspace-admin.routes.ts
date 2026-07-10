import type { FastifyInstance } from "fastify";
import {
  addWorkspaceMemberSchema,
  createWorkspaceRoleSchema,
  memberListQuerySchema,
  settingsPageQuerySchema,
  updateWorkspaceMemberSchema,
  updateWorkspaceMemberProfileSchema,
  updateWorkspaceRoleSchema,
  workspaceIdParamSchema,
  workspaceMemberParamsSchema,
  workspaceRoleParamsSchema,
} from "@orrbit/shared";
import { authenticate, requireUser } from "../../middlewares/authenticate.js";
import { requireWorkspacePermission } from "../../lib/permissions.js";
import { listAuditEvents } from "../settings/audit.service.js";
import * as memberService from "./member.service.js";
import * as roleService from "./role.service.js";

export async function workspaceAdminRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", authenticate);

  app.get("/workspaces/:workspaceId/members", async (request) => {
    const { workspaceId } = workspaceIdParamSchema.parse(request.params);
    return memberService.listMembers(
      requireUser(request).id,
      workspaceId,
      memberListQuerySchema.parse(request.query),
    );
  });

  app.patch("/workspaces/:workspaceId/members/me/profile", async (request) => {
    const { workspaceId } = workspaceIdParamSchema.parse(request.params);
    const input = updateWorkspaceMemberProfileSchema.parse(request.body);
    const member = await memberService.updateMyWorkspaceProfile(
      requireUser(request).id,
      workspaceId,
      input.displayName ?? null,
    );
    return { member };
  });

  app.post("/workspaces/:workspaceId/members", async (request, reply) => {
    const { workspaceId } = workspaceIdParamSchema.parse(request.params);
    const member = await memberService.addMember(
      requireUser(request).id,
      workspaceId,
      addWorkspaceMemberSchema.parse(request.body),
    );
    return reply.status(201).send({ member });
  });

  app.patch("/workspaces/:workspaceId/members/:memberId", async (request) => {
    const { workspaceId, memberId } = workspaceMemberParamsSchema.parse(
      request.params,
    );
    const member = await memberService.updateMember(
      requireUser(request).id,
      workspaceId,
      memberId,
      updateWorkspaceMemberSchema.parse(request.body),
    );
    return { member };
  });

  app.delete(
    "/workspaces/:workspaceId/members/:memberId",
    async (request, reply) => {
      const { workspaceId, memberId } = workspaceMemberParamsSchema.parse(
        request.params,
      );
      await memberService.removeMember(
        requireUser(request).id,
        workspaceId,
        memberId,
      );
      return reply.status(204).send();
    },
  );

  app.post("/workspaces/:workspaceId/leave", async (request, reply) => {
    const { workspaceId } = workspaceIdParamSchema.parse(request.params);
    await memberService.leaveWorkspace(requireUser(request).id, workspaceId);
    return reply.status(204).send();
  });

  app.get("/workspaces/:workspaceId/roles", async (request) => {
    const { workspaceId } = workspaceIdParamSchema.parse(request.params);
    return {
      roles: await roleService.listRoles(requireUser(request).id, workspaceId),
    };
  });

  app.post("/workspaces/:workspaceId/roles", async (request, reply) => {
    const { workspaceId } = workspaceIdParamSchema.parse(request.params);
    const role = await roleService.createRole(
      requireUser(request).id,
      workspaceId,
      createWorkspaceRoleSchema.parse(request.body),
    );
    return reply.status(201).send({ role });
  });

  app.patch("/workspaces/:workspaceId/roles/:roleId", async (request) => {
    const { workspaceId, roleId } = workspaceRoleParamsSchema.parse(
      request.params,
    );
    const role = await roleService.updateRole(
      requireUser(request).id,
      workspaceId,
      roleId,
      updateWorkspaceRoleSchema.parse(request.body),
    );
    return { role };
  });

  app.delete("/workspaces/:workspaceId/roles/:roleId", async (request, reply) => {
    const { workspaceId, roleId } = workspaceRoleParamsSchema.parse(
      request.params,
    );
    await roleService.deleteRole(requireUser(request).id, workspaceId, roleId);
    return reply.status(204).send();
  });

  app.get("/workspaces/:workspaceId/activity", async (request) => {
    const { workspaceId } = workspaceIdParamSchema.parse(request.params);
    const userId = requireUser(request).id;
    await requireWorkspacePermission(userId, workspaceId, "audit.view");
    return listAuditEvents({
      workspaceId,
      ...settingsPageQuerySchema.parse(request.query),
    });
  });

  app.get("/workspaces/:workspaceId/capabilities", async (request) => {
    const { workspaceId } = workspaceIdParamSchema.parse(request.params);
    await roleService.listRoles(requireUser(request).id, workspaceId);
    return {
      capabilities: {
        members: { available: true },
        customRoles: { available: true },
        auditHistory: { available: true },
        existingUserInvites: { available: true },
        invitationLinks: {
          available: false,
          reason: "Email delivery and signed invitation links are not configured",
        },
        integrations: {
          available: false,
          reason: "No external integration providers are configured",
        },
      },
    };
  });
}
