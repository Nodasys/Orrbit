import type { LifecycleJob } from "@prisma/client";
import type {
  RequestWorkspaceDeletionInput,
  TransferWorkspaceOwnershipInput,
} from "@orrbit/shared";
import { prisma } from "../../lib/prisma.js";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from "../../lib/errors.js";
import { verifyPassword } from "../../lib/password.js";
import { recordAuditEvent } from "../settings/audit.service.js";
import { createNotification } from "../notifications/notification.service.js";
import {
  cancelLifecycleJobs,
  completeLifecycleJob,
  enqueueLifecycleJob,
  toLifecycleJobDTO,
  updateLifecycleProgress,
} from "./job.service.js";
import { deleteLegacyAttachmentPermanently } from "../attachments/attachment.service.js";

const DEFAULT_COOLING_OFF_DAYS = 7;
const BATCH = 200;

async function requireOwnerWithPassword(
  actorId: string,
  workspaceId: string,
  password: string,
) {
  const [workspace, actor] = await Promise.all([
    prisma.workspace.findUnique({ where: { id: workspaceId } }),
    prisma.user.findUnique({ where: { id: actorId } }),
  ]);
  if (!workspace || workspace.ownerId !== actorId) {
    throw new NotFoundError("Workspace not found");
  }
  if (!actor || !(await verifyPassword(actor.passwordHash, password))) {
    throw new UnauthorizedError("Password is incorrect");
  }
  return workspace;
}

async function notifyWorkspaceAdministrators(
  workspaceId: string,
  actorId: string,
  action: "ownership_transferred" | "deletion_requested" | "deletion_cancelled",
): Promise<void> {
  const administrators = await prisma.workspaceMember.findMany({
    where: {
      workspaceId,
      role: { in: ["owner", "admin"] },
      userId: { not: actorId },
    },
    select: { userId: true },
  });
  await Promise.all(
    administrators.map(({ userId }) =>
      createNotification({
        userId,
        type: "PERMISSIONS_CHANGED",
        workspaceId,
        actorUserId: actorId,
        deduplicationKey: `workspace-lifecycle:${workspaceId}:${action}:${userId}`,
        metadata: { action, workspaceId },
      }),
    ),
  );
}

export async function transferWorkspaceOwnership(
  actorId: string,
  workspaceId: string,
  input: TransferWorkspaceOwnershipInput,
): Promise<void> {
  const workspace = await requireOwnerWithPassword(actorId, workspaceId, input.password);
  if (workspace.lifecycleState !== "active") {
    throw new ConflictError("Ownership cannot change during workspace deletion");
  }
  if (input.confirmation !== `TRANSFER ${workspace.name}`) {
    throw new ForbiddenError(`Type TRANSFER ${workspace.name} to confirm`);
  }
  if (input.targetUserId === actorId) throw new ConflictError("You already own this workspace");
  const target = await prisma.workspaceMember.findUnique({
    where: {
      workspaceId_userId: { workspaceId, userId: input.targetUserId },
    },
    include: { user: true },
  });
  if (
    !target ||
    target.user.accountState !== "active" ||
    target.user.deletedAt ||
    target.user.disabledAt
  ) {
    throw new NotFoundError("Target must be an active workspace member");
  }
  await prisma.$transaction(async (tx) => {
    await tx.workspaceMember.update({
      where: { workspaceId_userId: { workspaceId, userId: actorId } },
      data: { role: "admin" },
    });
    await tx.workspaceMember.update({
      where: {
        workspaceId_userId: { workspaceId, userId: input.targetUserId },
      },
      data: { role: "owner", customRoleId: null },
    });
    await tx.workspace.update({
      where: { id: workspaceId },
      data: {
        ownerId: input.targetUserId,
        permissionVersion: { increment: 1 },
      },
    });
  });
  await recordAuditEvent({
    actorId,
    workspaceId,
    action: "workspace.ownership_transferred",
    targetType: "user",
    targetId: input.targetUserId,
    metadata: { previousOwnerId: actorId, newOwnerId: input.targetUserId },
  });
  await notifyWorkspaceAdministrators(workspaceId, actorId, "ownership_transferred");
}

export async function requestWorkspaceDeletion(
  actorId: string,
  workspaceId: string,
  input: RequestWorkspaceDeletionInput,
) {
  const workspace = await requireOwnerWithPassword(actorId, workspaceId, input.password);
  if (input.confirmation !== `DELETE ${workspace.name}`) {
    throw new ForbiddenError(`Type DELETE ${workspace.name} to confirm`);
  }
  if (workspace.lifecycleState === "deletion_pending") {
    const existing = await prisma.lifecycleJob.findFirst({
      where: {
        type: "workspace_deletion",
        targetId: workspaceId,
        status: { in: ["queued", "processing"] },
      },
      orderBy: { createdAt: "desc" },
    });
    if (existing) return toLifecycleJobDTO(existing);
  }
  if (workspace.lifecycleState !== "active") {
    throw new ConflictError("Workspace deletion is already irreversible");
  }
  const now = new Date();
  const scheduledAt = new Date(
    now.getTime() +
      (input.coolingOffDays ?? DEFAULT_COOLING_OFF_DAYS) * 86_400_000,
  );
  const job = await prisma.$transaction(async (tx) => {
    await tx.workspace.update({
      where: { id: workspaceId },
      data: {
        lifecycleState: "deletion_pending",
        deletionRequestedAt: now,
        deletionScheduledAt: scheduledAt,
        deletionCancelledAt: null,
        permissionVersion: { increment: 1 },
      },
    });
    await tx.workspaceInvite.updateMany({
      where: { workspaceId, revokedAt: null },
      data: { revokedAt: now },
    });
    return enqueueLifecycleJob(
      {
        type: "workspace_deletion",
        targetType: "workspace",
        targetId: workspaceId,
        requestedById: actorId,
        idempotencyKey: `workspace-deletion:${workspaceId}:${now.toISOString()}`,
        phase: "validate",
        runAfter: scheduledAt,
      },
      tx,
    );
  });
  await recordAuditEvent({
    actorId,
    workspaceId,
    action: "workspace.deletion_requested",
    targetType: "workspace",
    targetId: workspaceId,
    metadata: { scheduledAt: scheduledAt.toISOString() },
  });
  await notifyWorkspaceAdministrators(workspaceId, actorId, "deletion_requested");
  return toLifecycleJobDTO(job);
}

export async function cancelWorkspaceDeletion(
  actorId: string,
  workspaceId: string,
  password: string,
): Promise<void> {
  const workspace = await requireOwnerWithPassword(actorId, workspaceId, password);
  if (
    workspace.lifecycleState !== "deletion_pending" ||
    !workspace.deletionScheduledAt ||
    workspace.deletionScheduledAt <= new Date()
  ) {
    throw new ConflictError("Workspace deletion can no longer be cancelled");
  }
  await prisma.$transaction(async (tx) => {
    await tx.workspace.update({
      where: { id: workspaceId },
      data: {
        lifecycleState: "active",
        deletionScheduledAt: null,
        deletionCancelledAt: new Date(),
        permissionVersion: { increment: 1 },
      },
    });
    await cancelLifecycleJobs("workspace", workspaceId, "workspace_deletion", tx);
  });
  await recordAuditEvent({
    actorId,
    workspaceId,
    action: "workspace.deletion_cancelled",
    targetType: "workspace",
    targetId: workspaceId,
  });
  await notifyWorkspaceAdministrators(workspaceId, actorId, "deletion_cancelled");
}

async function advance(jobId: string, phase: string): Promise<void> {
  await updateLifecycleProgress(jobId, { phase, cursor: null });
}

export async function processWorkspaceDeletionPhase(job: LifecycleJob): Promise<void> {
  const workspaceId = job.targetId;
  if (job.phase === "validate") {
    const workspace = await prisma.workspace.findUnique({ where: { id: workspaceId } });
    if (!workspace || workspace.lifecycleState !== "deletion_pending") {
      await prisma.lifecycleJob.update({
        where: { id: job.id },
        data: { status: "cancelled", phase: "cancelled", completedAt: new Date() },
      });
      return;
    }
    await prisma.workspace.update({
      where: { id: workspaceId },
      data: {
        lifecycleState: "deleting",
        permissionVersion: { increment: 1 },
      },
    });
    await advance(job.id, "messages");
    return;
  }
  if (job.phase === "messages") {
    const rows = await prisma.message.findMany({
      where: { channel: { workspaceId }, deletedAt: null },
      select: { id: true },
      take: BATCH,
    });
    if (rows.length > 0) {
      await prisma.message.updateMany({
        where: { id: { in: rows.map(({ id }) => id) } },
        data: { deletedAt: new Date() },
      });
      await updateLifecycleProgress(job.id, { incrementProcessedItems: rows.length });
      return;
    }
    await advance(job.id, "conversation_messages");
    return;
  }
  if (job.phase === "conversation_messages") {
    const rows = await prisma.conversationMessage.findMany({
      where: { conversation: { workspaceId }, deletedAt: null },
      select: { id: true },
      take: BATCH,
    });
    if (rows.length > 0) {
      await prisma.conversationMessage.updateMany({
        where: { id: { in: rows.map(({ id }) => id) } },
        data: { deletedAt: new Date() },
      });
      await updateLifecycleProgress(job.id, { incrementProcessedItems: rows.length });
      return;
    }
    await advance(job.id, "media");
    return;
  }
  if (job.phase === "media") {
    const rows = await prisma.mediaAttachment.findMany({
      where: { workspaceId, deletedAt: null },
      select: { id: true },
      take: BATCH,
    });
    if (rows.length > 0) {
      await prisma.mediaAttachment.updateMany({
        where: { id: { in: rows.map(({ id }) => id) } },
        data: {
          deletedAt: new Date(),
          status: "pending_deletion",
          retentionState: "pending_deletion",
        },
      });
      await updateLifecycleProgress(job.id, { incrementProcessedItems: rows.length });
      return;
    }
    await advance(job.id, "legacy_attachments");
    return;
  }
  if (job.phase === "legacy_attachments") {
    const rows = await prisma.attachment.findMany({
      where: { workspaceId },
      select: { id: true },
      take: 50,
    });
    if (rows.length > 0) {
      for (const row of rows) await deleteLegacyAttachmentPermanently(row.id);
      await updateLifecycleProgress(job.id, { incrementProcessedItems: rows.length });
      return;
    }
    await advance(job.id, "channels");
    return;
  }
  if (job.phase === "channels") {
    const rows = await prisma.channel.findMany({
      where: { workspaceId, deletedAt: null },
      select: { id: true },
      take: BATCH,
    });
    if (rows.length > 0) {
      await prisma.channel.updateMany({
        where: { id: { in: rows.map(({ id }) => id) } },
        data: { deletedAt: new Date() },
      });
      await updateLifecycleProgress(job.id, { incrementProcessedItems: rows.length });
      return;
    }
    await advance(job.id, "conversations");
    return;
  }
  if (job.phase === "conversations") {
    const rows = await prisma.conversation.findMany({
      where: { workspaceId, deletedAt: null },
      select: { id: true },
      take: BATCH,
    });
    if (rows.length > 0) {
      await prisma.conversation.updateMany({
        where: { id: { in: rows.map(({ id }) => id) } },
        data: { deletedAt: new Date() },
      });
      await updateLifecycleProgress(job.id, { incrementProcessedItems: rows.length });
      return;
    }
    await advance(job.id, "channel_members");
    return;
  }
  if (job.phase === "channel_members") {
    const rows = await prisma.channelMember.findMany({
      where: { channel: { workspaceId } },
      select: { id: true },
      take: BATCH,
    });
    if (rows.length > 0) {
      await prisma.channelMember.deleteMany({
        where: { id: { in: rows.map(({ id }) => id) } },
      });
      await updateLifecycleProgress(job.id, { incrementProcessedItems: rows.length });
      return;
    }
    await advance(job.id, "members");
    return;
  }
  if (job.phase === "members") {
    const rows = await prisma.workspaceMember.findMany({
      where: { workspaceId },
      select: { id: true },
      take: BATCH,
    });
    if (rows.length > 0) {
      await prisma.workspaceMember.deleteMany({
        where: { id: { in: rows.map(({ id }) => id) } },
      });
      await updateLifecycleProgress(job.id, { incrementProcessedItems: rows.length });
      return;
    }
    await advance(job.id, "finish");
    return;
  }
  if (job.phase === "finish") {
    const now = new Date();
    await prisma.workspace.update({
      where: { id: workspaceId },
      data: {
        lifecycleState: "deleted",
        deletedAt: now,
        deletionScheduledAt: null,
      },
    });
    await completeLifecycleJob(job.id, {
      result: "completed",
      messages: "soft-deleted in bounded batches",
      files: "scheduled for media deletion",
      invitations: "revoked when deletion was requested",
      memberships: "removed",
      auditRecords: "retained on the workspace record",
      backups:
        "Existing backups are not rewritten and expire through configured backup retention.",
    });
  }
}
