import type {
  CreateWorkspaceInput,
  UpdateWorkspaceInput,
  WorkspaceDTO,
} from "@orrbit/shared";
import { WORKSPACE_PERMISSIONS } from "@orrbit/shared";
import { prisma } from "../../lib/prisma.js";
import { toWorkspaceDTO } from "../../lib/mappers.js";
import { ConflictError } from "../../lib/errors.js";
import {
  requireWorkspaceMembership,
  requireWorkspacePermission,
  requireWorkspaceRole,
} from "../../lib/permissions.js";
import { recordAuditEvent } from "../settings/audit.service.js";
import { appendSyncEvent, dispatchSyncEvent } from "../sync/sync.service.js";
import { resolvePermissionDocuments } from "../../lib/permission-resolution.js";

function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

async function uniqueSlug(base: string): Promise<string> {
  const root = base || "workspace";
  let candidate = root;
  let n = 1;
  // Retry with numeric suffixes until a free slug is found.
  while (await prisma.workspace.findUnique({ where: { slug: candidate } })) {
    n += 1;
    candidate = `${root}-${n}`;
  }
  return candidate;
}

export async function listWorkspaces(userId: string): Promise<WorkspaceDTO[]> {
  const memberships = await prisma.workspaceMember.findMany({
    where: { userId, workspace: { deletedAt: null } },
    include: { workspace: true, customRole: true },
    orderBy: { workspace: { createdAt: "asc" } },
  });

  return memberships.map((membership) =>
    toWorkspaceDTO(
      membership.workspace,
      membership.role,
      Object.values(WORKSPACE_PERMISSIONS).filter((permission) =>
        resolvePermissionDocuments(
          membership.role,
          membership.customRole?.permissions,
          membership.permissionOverrides,
          permission,
        ),
      ),
    ),
  );
}

export async function createWorkspace(
  userId: string,
  input: CreateWorkspaceInput,
): Promise<WorkspaceDTO> {
  const requestedSlug = input.slug ? slugify(input.slug) : slugify(input.name);
  const slug = await uniqueSlug(requestedSlug);

  const { workspace, eventId } = await prisma.$transaction(async (tx) => {
    const workspace = await tx.workspace.create({
      data: {
        name: input.name,
        slug,
        ownerId: userId,
        members: { create: { userId, role: "owner" } },
        gifSettings: { create: {} },
        channels: {
          create: {
            name: "general",
            topic: "Team-wide discussion",
            type: "public",
            createdById: userId,
            members: { create: { userId } },
          },
        },
      },
    });
    const event = await appendSyncEvent(tx, {
      scopeKind: "workspace",
      scopeId: workspace.id,
      workspaceId: workspace.id,
      type: "workspace.created",
      entityType: "workspace",
      entityId: workspace.id,
      actorId: userId,
      payload: {},
    });
    return { workspace, eventId: event.id };
  });
  await dispatchSyncEvent(eventId);

  await recordAuditEvent({
    actorId: userId,
    workspaceId: workspace.id,
    action: "workspace.created",
    targetType: "workspace",
    targetId: workspace.id,
  });
  return toWorkspaceDTO(workspace, "owner");
}

export async function getWorkspace(
  userId: string,
  workspaceId: string,
): Promise<WorkspaceDTO> {
  const membership = await requireWorkspaceMembership(userId, workspaceId);
  const workspace = await prisma.workspace.findUniqueOrThrow({
    where: { id: workspaceId },
  });
  return toWorkspaceDTO(workspace, membership.role);
}

export async function updateWorkspace(
  userId: string,
  workspaceId: string,
  input: UpdateWorkspaceInput,
): Promise<WorkspaceDTO> {
  const membership = await requireWorkspacePermission(
    userId,
    workspaceId,
    WORKSPACE_PERMISSIONS.MANAGE_WORKSPACE,
  );

  try {
    const { workspace, eventId } = await prisma.$transaction(async (tx) => {
      const workspace = await tx.workspace.update({
        where: { id: workspaceId },
        data: {
          name: input.name,
          description: input.description,
          visibility: input.visibility,
        },
      });
      const event = await appendSyncEvent(tx, {
        scopeKind: "workspace",
        scopeId: workspaceId,
        workspaceId,
        type: "workspace.updated",
        entityType: "workspace",
        entityId: workspaceId,
        actorId: userId,
        payload: {},
      });
      return { workspace, eventId: event.id };
    });
    await dispatchSyncEvent(eventId);
    await recordAuditEvent({
      actorId: userId,
      workspaceId,
      action: "workspace.updated",
      targetType: "workspace",
      targetId: workspaceId,
      metadata: { fields: Object.keys(input) },
    });
    return toWorkspaceDTO(workspace, membership.role);
  } catch (err) {
    if (err instanceof Error && err.message.includes("Unique constraint")) {
      throw new ConflictError("Workspace name or slug already in use");
    }
    throw err;
  }
}

export async function updateWorkspaceFeatures(
  userId: string,
  workspaceId: string,
  input: { conversationsEnabled?: boolean; foldersEnabled?: boolean },
): Promise<WorkspaceDTO> {
  const membership = await requireWorkspacePermission(
    userId,
    workspaceId,
    WORKSPACE_PERMISSIONS.MANAGE_WORKSPACE,
  );

  const { workspace, eventId } = await prisma.$transaction(async (tx) => {
    const workspace = await tx.workspace.update({
      where: { id: workspaceId },
      data: {
        conversationsEnabled: input.conversationsEnabled,
        foldersEnabled: input.foldersEnabled,
      },
    });
    const event = await appendSyncEvent(tx, {
      scopeKind: "workspace",
      scopeId: workspaceId,
      workspaceId,
      type: "workspace.updated",
      entityType: "workspace",
      entityId: workspaceId,
      actorId: userId,
      payload: {},
    });
    return { workspace, eventId: event.id };
  });
  await dispatchSyncEvent(eventId);
  await recordAuditEvent({
    actorId: userId,
    workspaceId,
    action: "workspace.features_updated",
    targetType: "workspace",
    targetId: workspaceId,
    metadata: { ...input },
  });
  return toWorkspaceDTO(workspace, membership.role);
}

export async function deleteWorkspace(
  userId: string,
  workspaceId: string,
): Promise<void> {
  const membership = await requireWorkspaceRole(userId, workspaceId, "owner");
  const eventId = await prisma.$transaction(async (tx) => {
    await tx.workspace.update({
      where: { id: workspaceId },
      data: { deletedAt: new Date() },
    });
    return (
      await appendSyncEvent(tx, {
        scopeKind: "workspace",
        scopeId: workspaceId,
        workspaceId,
        type: "workspace.deleted",
        entityType: "workspace",
        entityId: workspaceId,
        actorId: userId,
        payload: {},
      })
    ).id;
  });
  await dispatchSyncEvent(eventId);
  await recordAuditEvent({
    actorId: userId,
    workspaceId,
    action: "workspace.deleted",
    targetType: "workspace",
    targetId: workspaceId,
    metadata: { role: membership.role },
  });
}
