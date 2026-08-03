import {
  assignInstanceMemberRolesSchema,
  createInstanceRoleSchema,
  createInstanceUserSchema,
  registrationPolicySchema,
  reorderInstanceRolesSchema,
  transferOwnershipSchema,
  updateInstanceRoleSchema,
} from "@orrbit/shared";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { authenticate, requireUser } from "../../middlewares/authenticate.js";
import * as memberService from "./instance-member.service.js";
import * as roleService from "./instance-role.service.js";
import { assignRolesToUser } from "./instance-role.service.js";
import { transferInstanceOwnership } from "./ownership.service.js";

const deleteMemberSchema = z
  .object({
    password: z.string().min(1).max(200),
    confirmation: z.string().trim().min(1).max(200),
  })
  .strict();

export async function instanceAdminRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", authenticate);

  app.get("/instance/members", async (request) => {
    const user = requireUser(request);
    const query =
      typeof request.query === "object" && request.query && "q" in request.query
        ? String((request.query as { q?: string }).q ?? "")
        : "";
    return { members: await memberService.listInstanceMembers(user.id, query || undefined) };
  });

  app.get("/instance/registration-policy", async (request) => ({
    policy: await memberService.getRegistrationPolicy(requireUser(request).id),
  }));

  app.patch("/instance/registration-policy", async (request) => {
    const { policy } = registrationPolicySchema.parse(request.body);
    await memberService.setRegistrationPolicy(requireUser(request).id, policy);
    return { policy };
  });

  app.get("/instance/members/:memberId", async (request) => {
    const user = requireUser(request);
    const { memberId } = request.params as { memberId: string };
    return { member: await memberService.getInstanceMember(user.id, memberId) };
  });

  app.post("/instance/members", async (request) => {
    const user = requireUser(request);
    const body = createInstanceUserSchema.parse(request.body);
    return {
      member: await memberService.createInstanceMember(user.id, body),
    };
  });

  app.patch("/instance/members/:memberId/roles", async (request) => {
    const user = requireUser(request);
    const { memberId } = request.params as { memberId: string };
    const body = assignInstanceMemberRolesSchema.parse(request.body);
    await assignRolesToUser(user.id, memberId, body.roleIds);
    return { member: await memberService.getInstanceMember(user.id, memberId) };
  });

  app.patch("/instance/members/:memberId/disable", async (request) => {
    const user = requireUser(request);
    const { memberId } = request.params as { memberId: string };
    await memberService.disableInstanceMember(user.id, memberId);
    return { ok: true };
  });

  app.patch("/instance/members/:memberId/restore", async (request) => {
    const user = requireUser(request);
    const { memberId } = request.params as { memberId: string };
    await memberService.restoreInstanceMember(user.id, memberId);
    return { ok: true };
  });

  app.patch("/instance/members/:memberId/approve", async (request) => {
    const user = requireUser(request);
    const { memberId } = request.params as { memberId: string };
    await memberService.approveInstanceMember(user.id, memberId);
    return { ok: true };
  });

  app.delete("/instance/members/:memberId", async (request) => {
    const user = requireUser(request);
    const { memberId } = request.params as { memberId: string };
    await memberService.deleteInstanceMember(
      user.id,
      memberId,
      deleteMemberSchema.parse(request.body),
    );
    return { ok: true, status: "deletion_pending" };
  });

  app.get("/instance/roles", async (request) => {
    const user = requireUser(request);
    return { roles: await roleService.listInstanceRoles(user.id) };
  });

  app.post("/instance/roles", async (request) => {
    const user = requireUser(request);
    const body = createInstanceRoleSchema.parse(request.body);
    return { role: await roleService.createInstanceRole(user.id, body) };
  });

  app.patch("/instance/roles/:roleId", async (request) => {
    const user = requireUser(request);
    const { roleId } = request.params as { roleId: string };
    const body = updateInstanceRoleSchema.parse(request.body);
    return { role: await roleService.updateInstanceRole(user.id, roleId, body) };
  });

  app.delete("/instance/roles/:roleId", async (request) => {
    const user = requireUser(request);
    const { roleId } = request.params as { roleId: string };
    await roleService.deleteInstanceRole(user.id, roleId);
    return { ok: true };
  });

  app.put("/instance/roles/reorder", async (request) => {
    const user = requireUser(request);
    const body = reorderInstanceRolesSchema.parse(request.body);
    return { roles: await roleService.reorderInstanceRoles(user.id, body.roleIds) };
  });

  app.get("/instance/me/permissions", async (request) => ({
    permissions: await roleService.getMyInstancePermissions(requireUser(request).id),
  }));

  app.post("/instance/ownership/transfer", async (request) => {
    const user = requireUser(request);
    const body = transferOwnershipSchema.parse(request.body);
    await transferInstanceOwnership(user.id, body);
    return { ok: true };
  });
}
