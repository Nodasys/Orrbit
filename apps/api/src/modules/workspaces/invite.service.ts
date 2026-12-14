import { createHash, randomBytes } from "node:crypto";
import type {
  CreateWorkspaceInviteInput,
  InvitePreviewDTO,
  WorkspaceInviteDTO,
} from "@orrbit/shared";
import { WORKSPACE_PERMISSIONS } from "@orrbit/shared";
import { decryptString, encryptString } from "../../lib/encryption.js";
import { BadRequestError, ForbiddenError, NotFoundError } from "../../lib/errors.js";
import { requireWorkspaceMembership, requireWorkspacePermission } from "../../lib/permissions.js";
import { prisma } from "../../lib/prisma.js";
import { notifyMemberJoined } from "../integrations/webhook.service.js";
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

export function hashInviteToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function decryptedInviteCode(invite: {
  code: string;
  codeCiphertext: string | null;
  codeIv: string | null;
  codeAuthTag: string | null;
  codeKeyVersion: number | null;
}): string {
  if (
    invite.codeCiphertext &&
    invite.codeIv &&
    invite.codeAuthTag &&
    invite.codeKeyVersion != null
  ) {
    return decryptString({
      ciphertext: invite.codeCiphertext,
      iv: invite.codeIv,
      authTag: invite.codeAuthTag,
      keyVersion: invite.codeKeyVersion,
    });
  }
  return invite.code;
}

async function upgradeLegacyInvite(id: string, token: string): Promise<void> {
  const encrypted = encryptString(token);
  await prisma.workspaceInvite.updateMany({
    where: { id, codeCiphertext: null },
    data: {
      code: hashInviteToken(token),
      codeCiphertext: encrypted.ciphertext,
      codeIv: encrypted.iv,
      codeAuthTag: encrypted.authTag,
      codeKeyVersion: encrypted.keyVersion,
    },
  });
}

function toInviteDTO(invite: {
  id: string;
  workspaceId: string;
  code: string;
  codeCiphertext: string | null;
  codeIv: string | null;
  codeAuthTag: string | null;
  codeKeyVersion: number | null;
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
    code: decryptedInviteCode(invite),
    createdBy: {
      id: invite.createdBy.id,
      displayName: invite.createdBy.displayName ?? invite.createdBy.username ?? invite.createdBy.id,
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
  codeCiphertext: true,
  codeIv: true,
  codeAuthTag: true,
  codeKeyVersion: true,
  expiresAt: true,
  maxUses: true,
  usesCount: true,
  revokedAt: true,
  createdAt: true,
  createdBy: {
    select: { id: true, displayName: true, username: true },
  },
} as const;

export async function runNoncriticalInviteSideEffect(
  label: string,
  effect: () => Promise<void>,
): Promise<void> {
  try {
    await effect();
  } catch (error) {
    console.error(
      `[workspace-invite] ${label} failed`,
      error instanceof Error ? error.message : "Unknown error",
    );
  }
}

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
  await requireWorkspacePermission(userId, workspaceId, WORKSPACE_PERMISSIONS.MANAGE_INVITES);
  const invites = await prisma.workspaceInvite.findMany({
    where: {
      workspaceId,
      revokedAt: null,
      AND: [
        { OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
        {
          OR: [{ maxUses: null }, { usesCount: { lt: prisma.workspaceInvite.fields.maxUses } }],
        },
      ],
    },
    orderBy: { createdAt: "desc" },
    select: inviteSelect,
  });
  await Promise.all(
    invites
      .filter((invite) => !invite.codeCiphertext)
      .map((invite) => upgradeLegacyInvite(invite.id, invite.code)),
  );
  return invites.map(toInviteDTO);
}

export async function createInvite(
  userId: string,
  workspaceId: string,
  input: CreateWorkspaceInviteInput,
): Promise<WorkspaceInviteDTO> {
  await requireWorkspacePermission(userId, workspaceId, WORKSPACE_PERMISSIONS.CREATE_INVITES);
  if (input.expiresIn === "never") {
    const membership = await requireWorkspaceMembership(userId, workspaceId);
    if (membership.role !== "owner") {
      throw new ForbiddenError("Only workspace owners can create non-expiring invites");
    }
  }

  const code = generateInviteCode();
  const encrypted = encryptString(code);
  const invite = await prisma.workspaceInvite.create({
    data: {
      workspaceId,
      code: hashInviteToken(code),
      codeCiphertext: encrypted.ciphertext,
      codeIv: encrypted.iv,
      codeAuthTag: encrypted.authTag,
      codeKeyVersion: encrypted.keyVersion,
      createdById: userId,
      expiresAt: inviteExpirationDate(input.expiresIn),
      maxUses: inviteMaxUses(input.maxUses),
    },
    select: inviteSelect,
  });

  await runNoncriticalInviteSideEffect("invite.created audit", () =>
    recordAuditEvent({
      actorId: userId,
      workspaceId,
      action: "invite.created",
      targetType: "workspace_invite",
      targetId: invite.id,
      metadata: { expiresIn: input.expiresIn, maxUses: input.maxUses },
    }),
  );

  return toInviteDTO(invite);
}

export async function revokeInvite(
  userId: string,
  workspaceId: string,
  inviteId: string,
): Promise<void> {
  await requireWorkspacePermission(userId, workspaceId, WORKSPACE_PERMISSIONS.MANAGE_INVITES);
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

  await runNoncriticalInviteSideEffect("invite.revoked audit", () =>
    recordAuditEvent({
      actorId: userId,
      workspaceId,
      action: "invite.revoked",
      targetType: "workspace_invite",
      targetId: inviteId,
    }),
  );
}

export async function getInvitePreview(code: string): Promise<InvitePreviewDTO> {
  const invite = await prisma.workspaceInvite.findFirst({
    where: { OR: [{ code: hashInviteToken(code) }, { code }] },
    select: {
      id: true,
      code: true,
      codeCiphertext: true,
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
  if (!invite.codeCiphertext && invite.code === code) await upgradeLegacyInvite(invite.id, code);

  const expired = invite.expiresAt ? invite.expiresAt.getTime() < Date.now() : false;
  const revoked = invite.revokedAt !== null;
  const maxUsesReached = invite.maxUses !== null && invite.usesCount >= invite.maxUses;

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
  const invite = await prisma.workspaceInvite.findFirst({
    where: { OR: [{ code: hashInviteToken(code) }, { code }] },
    select: {
      id: true,
      code: true,
      codeCiphertext: true,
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
  if (!invite.codeCiphertext && invite.code === code) await upgradeLegacyInvite(invite.id, code);
  if (!isInviteActive(invite)) {
    throw new BadRequestError("This invite is no longer valid");
  }

  const alreadyMember = await prisma.$transaction(async (tx) => {
    const existing = await tx.workspaceMember.findUnique({
      where: {
        workspaceId_userId: { workspaceId: invite.workspaceId, userId },
      },
      select: { id: true },
    });
    if (existing) return true;

    const consumed = await tx.workspaceInvite.updateMany({
      where: {
        id: invite.id,
        revokedAt: null,
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
        ...(invite.maxUses === null ? {} : { usesCount: { lt: invite.maxUses } }),
      },
      data: { usesCount: { increment: 1 } },
    });
    if (consumed.count !== 1) {
      throw new BadRequestError("This invite is no longer valid");
    }

    await tx.workspaceMember.create({
      data: {
        workspaceId: invite.workspaceId,
        userId,
        role: "member",
      },
    });
    await tx.workspaceInviteAcceptance.create({
      data: { inviteId: invite.id, userId },
    });
    return false;
  });

  if (!alreadyMember) {
    await recordAuditEvent({
      actorId: userId,
      workspaceId: invite.workspaceId,
      action: "invite.accepted",
      targetType: "workspace_invite",
      targetId: invite.id,
    });
    const joined = await prisma.user.findUnique({
      where: { id: userId },
      select: { displayName: true },
    });
    notifyMemberJoined(invite.workspaceId, joined?.displayName ?? "A member");
  }
  return { workspaceId: invite.workspaceId, alreadyMember };
}
