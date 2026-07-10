import { randomBytes } from "node:crypto";
import type {
  CreateWorkspaceInviteInput,
  InvitePreviewDTO,
  WorkspaceInviteDTO,
} from "@orrbit/shared";
import { WORKSPACE_PERMISSIONS } from "@orrbit/shared";
import { prisma } from "../../lib/prisma.js";
import { BadRequestError, ForbiddenError, NotFoundError } from "../../lib/errors.js";
import {
  requireWorkspaceMembership,
  requireWorkspacePermission,
} from "../../lib/permissions.js";
import { recordAuditEvent } from "../settings/audit.service.js";

function inviteExpirationDate(expiresIn: CreateWorkspaceInviteInput["expiresIn"]): Date | null {
  const now = Date.now();
  switch (expiresIn) {
    case "1h":
      return new Date(now + 60 * 60 * 1000);
    case "24h":
      return new Date(now + 24 * 60 * 60 * 1000);
    case "7d":
      return new Date(now + 7 * 24 * 60 * 60 * 1000);
    case "never":
      return null;
    default:
      return new Date(now + 24 * 60 * 60 * 1000);
  }
}

function inviteMaxUses(maxUses: CreateWorkspaceInviteInput["maxUses"]): number | null {
  switch (maxUses) {
    case "1":
      return 1;
    case "5":
      return 5;
    case "10":
      return 10;
    default:
      return null;
  }
}

function generateInviteCode(): string {
  return randomBytes(24).toString("base64url");
}

function toInviteDTO(invite: {
  id: string;
  workspaceId: string;
  code: string;
  createdBy: { id: string; displayName: string | null; username: string | null };
  expiresAt: Date | null;
  maxUses: number | null;
  usesCount: number;
  revokedAt: Date | null;
  createdAt: Date;
}): WorkspaceInviteDTO {
  return {
    id: invite.id,
    workspaceId: invite.workspaceId,
    code: invite.code,
    createdBy: {
      id: invite.createdBy.id,
      displayName:
        invite.createdBy.displayName ??
        invite.createdBy.username ??
        invite.createdBy.id,
    },
    expiresAt: invite.expiresAt?.toISOString() ?? null,
    maxUses: invite.maxUses,
    usesCount: invite.usesCount,
    revokedAt: invite.revokedAt?.toISOString() ?? null,
    createdAt: invite.createdAt.toISOString(),
  };
}

const inviteSelect = {
  id: true,
  workspaceId: true,
  code: true,
  expiresAt: true,
  maxUses: true,
  usesCount: true,
  revokedAt: true,
  createdAt: true,
  createdBy: {
    select: { id: true, displayName: true, username: true },
  },
} as const;

function isInviteActive(invite: {
  expiresAt: Date | null;
  maxUses: number | null;
  usesCount: number;
  revokedAt: Date | null;
}): boolean {
  if (invite.revokedAt) return false;
  if (invite.expiresAt && invite.expiresAt.getTime() < Date.now()) return false;
  if (invite.maxUses !== null && invite.usesCount >= invite.maxUses) return false;
  return true;
}

export async function listInvites(
  userId: string,
  workspaceId: string,
): Promise<WorkspaceInviteDTO[]> {
  await requireWorkspacePermission(
    userId,
    workspaceId,
    WORKSPACE_PERMISSIONS.MANAGE_INVITES,
  );
  const invites = await prisma.workspaceInvite.findMany({
    where: { workspaceId, revokedAt: null },
    orderBy: { createdAt: "desc" },
    select: inviteSelect,
  });
  return invites.map(toInviteDTO);
}

export async function createInvite(
  userId: string,
  workspaceId: string,
  input: CreateWorkspaceInviteInput,
): Promise<WorkspaceInviteDTO> {
  await requireWorkspacePermission(
    userId,
    workspaceId,
    WORKSPACE_PERMISSIONS.CREATE_INVITES,
  );
  if (input.expiresIn === "never") {
    const membership = await requireWorkspaceMembership(userId, workspaceId);
    if (membership.role !== "owner") {
      throw new ForbiddenError("Only workspace owners can create non-expiring invites");
    }
  }

  const invite = await prisma.workspaceInvite.create({
    data: {
      workspaceId,
      code: generateInviteCode(),
      createdById: userId,
      expiresAt: inviteExpirationDate(input.expiresIn),
      maxUses: inviteMaxUses(input.maxUses),
    },
    select: inviteSelect,
  });

  await recordAuditEvent({
    actorId: userId,
    workspaceId,
    action: "invite.created",
    targetType: "workspace_invite",
    targetId: invite.id,
    metadata: { expiresIn: input.expiresIn, maxUses: input.maxUses },
  });

  return toInviteDTO(invite);
}

export async function revokeInvite(
  userId: string,
  workspaceId: string,
  inviteId: string,
): Promise<void> {
  await requireWorkspacePermission(
    userId,
    workspaceId,
    WORKSPACE_PERMISSIONS.MANAGE_INVITES,
  );
  const invite = await prisma.workspaceInvite.findFirst({
    where: { id: inviteId, workspaceId },
    select: { id: true, revokedAt: true },
  });
  if (!invite) throw new NotFoundError("Invite not found");
  if (invite.revokedAt) return;

  await prisma.workspaceInvite.update({
    where: { id: inviteId },
    data: { revokedAt: new Date() },
  });

  await recordAuditEvent({
    actorId: userId,
    workspaceId,
    action: "invite.revoked",
    targetType: "workspace_invite",
    targetId: inviteId,
  });
}

export async function getInvitePreview(code: string): Promise<InvitePreviewDTO> {
  const invite = await prisma.workspaceInvite.findUnique({
    where: { code },
    select: {
      expiresAt: true,
      maxUses: true,
      usesCount: true,
      revokedAt: true,
      workspace: {
        select: {
          name: true,
          iconUrl: true,
          deletedAt: true,
          _count: { select: { members: true } },
        },
      },
    },
  });
  if (!invite || invite.workspace.deletedAt) {
    throw new NotFoundError("Invite not found");
  }

  const expired = invite.expiresAt ? invite.expiresAt.getTime() < Date.now() : false;
  const revoked = invite.revokedAt !== null;
  const maxUsesReached =
    invite.maxUses !== null && invite.usesCount >= invite.maxUses;

  return {
    workspaceName: invite.workspace.name,
    workspaceIconUrl: invite.workspace.iconUrl,
    memberCount: invite.workspace._count.members,
    expired,
    revoked,
    maxUsesReached,
  };
}

export async function acceptInvite(
  userId: string,
  code: string,
): Promise<{ workspaceId: string; alreadyMember: boolean }> {
  const invite = await prisma.workspaceInvite.findUnique({
    where: { code },
    select: {
      id: true,
      workspaceId: true,
      expiresAt: true,
      maxUses: true,
      usesCount: true,
      revokedAt: true,
      workspace: { select: { deletedAt: true } },
    },
  });
  if (!invite || invite.workspace.deletedAt) {
    throw new NotFoundError("Invite not found");
  }
  if (!isInviteActive(invite)) {
    throw new BadRequestError("This invite is no longer valid");
  }

  const existing = await prisma.workspaceMember.findUnique({
    where: {
      workspaceId_userId: { workspaceId: invite.workspaceId, userId },
    },
    select: { id: true },
  });
  if (existing) {
    return { workspaceId: invite.workspaceId, alreadyMember: true };
  }

  await prisma.$transaction(async (tx) => {
    const fresh = await tx.workspaceInvite.findUnique({
      where: { id: invite.id },
      select: { usesCount: true, maxUses: true, revokedAt: true, expiresAt: true },
    });
    if (!fresh || !isInviteActive(fresh)) {
      throw new BadRequestError("This invite is no longer valid");
    }

    await tx.workspaceMember.create({
      data: {
        workspaceId: invite.workspaceId,
        userId,
        role: "member",
      },
    });
    await tx.workspaceInvite.update({
      where: { id: invite.id },
      data: { usesCount: { increment: 1 } },
    });
  });

  return { workspaceId: invite.workspaceId, alreadyMember: false };
}
