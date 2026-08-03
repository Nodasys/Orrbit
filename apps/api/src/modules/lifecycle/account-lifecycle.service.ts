import { createHash, randomBytes } from "node:crypto";
import type { RequestAccountDeletionInput } from "@orrbit/shared";
import type { LifecycleJob } from "@prisma/client";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from "../../lib/errors.js";
import { hashPassword, verifyPassword } from "../../lib/password.js";
import { prisma } from "../../lib/prisma.js";
import { recordSecurityAudit } from "../../lib/security-audit.js";
import { getStorageAdapter } from "../media/storage/index.js";
import { recordAuditEvent } from "../settings/audit.service.js";
import {
  cancelLifecycleJobs,
  completeLifecycleJob,
  enqueueLifecycleJob,
  toLifecycleJobDTO,
  updateLifecycleProgress,
} from "./job.service.js";

const DEFAULT_COOLING_OFF_DAYS = 7;
const BATCH = 200;
const TRACKING_TOKEN_TTL_MS = 45 * 86_400_000;

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

async function requireDeletionCandidate(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || user.deletedAt) throw new NotFoundError("Account not found");
  return user;
}

export async function requestAccountDeletion(userId: string, input: RequestAccountDeletionInput) {
  const user = await requireDeletionCandidate(userId);
  if (!(await verifyPassword(user.passwordHash, input.password))) {
    throw new UnauthorizedError("Password is incorrect");
  }
  if (input.confirmation !== `DELETE ${user.username}`) {
    throw new ForbiddenError(`Type DELETE ${user.username} to confirm`);
  }
  const owned = await prisma.workspace.findFirst({
    where: {
      ownerId: userId,
      lifecycleState: { in: ["active", "deletion_pending", "deleting"] },
    },
    select: { id: true },
  });
  if (owned) {
    throw new ForbiddenError("Transfer ownership or complete deletion of owned workspaces first");
  }
  if (user.accountState === "deletion_pending") {
    const existing = await prisma.lifecycleJob.findFirst({
      where: {
        type: "account_deletion",
        targetId: userId,
        status: { in: ["queued", "processing"] },
      },
      orderBy: { createdAt: "desc" },
    });
    if (existing) {
      return {
        job: toLifecycleJobDTO(existing),
        trackingToken: null,
        cancellationAvailableUntil: user.deletionScheduledAt?.toISOString() ?? null,
      };
    }
  }
  if (user.accountState !== "active") {
    throw new ConflictError("Only an active account can request deletion");
  }

  const now = new Date();
  const scheduledAt = new Date(
    now.getTime() + (input.coolingOffDays ?? DEFAULT_COOLING_OFF_DAYS) * 86_400_000,
  );
  const trackingToken = randomBytes(32).toString("base64url");
  const job = await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: userId },
      data: {
        accountState: "deletion_pending",
        deletionRequestedAt: now,
        deletionScheduledAt: scheduledAt,
        deletionCancelledAt: null,
      },
    });
    await tx.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: now },
    });
    await tx.userSession.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: now },
    });
    return enqueueLifecycleJob(
      {
        type: "account_deletion",
        targetType: "user",
        targetId: userId,
        requestedById: userId,
        idempotencyKey: `account-deletion:${userId}:${now.toISOString()}`,
        phase: "validate",
        runAfter: scheduledAt,
        publicTokenHash: hashToken(trackingToken),
        publicTokenExpiresAt: new Date(Date.now() + TRACKING_TOKEN_TTL_MS),
      },
      tx,
    );
  });
  await recordAuditEvent({
    actorId: userId,
    action: "account.deletion_requested",
    targetType: "user",
    targetId: userId,
    metadata: { scheduledAt: scheduledAt.toISOString() },
  });
  await recordSecurityAudit({
    userId,
    action: "account.deletion_requested",
    metadata: {
      scheduledAt: scheduledAt.toISOString(),
      sessionsRevoked: true,
      backupErasureImmediate: false,
    },
  });
  return {
    job: toLifecycleJobDTO(job),
    trackingToken,
    cancellationAvailableUntil: scheduledAt.toISOString(),
  };
}

export async function getAccountDeletionStatus(jobId: string, token: string) {
  const job = await prisma.lifecycleJob.findFirst({
    where: {
      id: jobId,
      type: "account_deletion",
      publicTokenHash: hashToken(token),
      publicTokenExpiresAt: { gt: new Date() },
    },
  });
  if (!job) throw new NotFoundError("Deletion status not found");
  return toLifecycleJobDTO(job);
}

export async function cancelAccountDeletion(identifier: string, password: string): Promise<void> {
  const normalized = identifier.trim().toLowerCase();
  const user = await prisma.user.findFirst({
    where: {
      OR: [{ email: normalized }, { usernameNormalized: normalized }],
      accountState: "deletion_pending",
      deletionScheduledAt: { gt: new Date() },
      deletedAt: null,
    },
  });
  if (!user || !(await verifyPassword(user.passwordHash, password))) {
    throw new UnauthorizedError("Invalid credentials or cancellation period expired");
  }
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: user.id },
      data: {
        accountState: "active",
        deletionScheduledAt: null,
        deletionCancelledAt: now,
      },
    });
    await cancelLifecycleJobs("user", user.id, "account_deletion", tx);
  });
  await recordSecurityAudit({
    userId: user.id,
    action: "account.deletion_cancelled",
  });
}

async function advance(jobId: string, phase: string): Promise<void> {
  await updateLifecycleProgress(jobId, { phase, cursor: null });
}

async function deleteIdBatch(
  job: LifecycleJob,
  findIds: () => Promise<Array<{ id: string }>>,
  deleteIds: (ids: string[]) => Promise<unknown>,
  nextPhase: string,
): Promise<void> {
  const rows = await findIds();
  if (rows.length === 0) {
    await advance(job.id, nextPhase);
    return;
  }
  await deleteIds(rows.map(({ id }) => id));
  await updateLifecycleProgress(job.id, {
    incrementProcessedItems: rows.length,
    cursor: rows.at(-1)?.id ?? null,
  });
}

export async function processAccountDeletionPhase(job: LifecycleJob): Promise<void> {
  const userId = job.targetId;
  if (job.phase === "validate") {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.accountState !== "deletion_pending") {
      await prisma.lifecycleJob.update({
        where: { id: job.id },
        data: { status: "cancelled", completedAt: new Date(), phase: "cancelled" },
      });
      return;
    }
    const owned = await prisma.workspace.count({
      where: {
        ownerId: userId,
        lifecycleState: { in: ["active", "deletion_pending", "deleting"] },
      },
    });
    if (owned > 0) throw new Error("Owned workspaces still require transfer or deletion");
    await advance(job.id, "channel_drafts");
    return;
  }
  if (job.phase === "channel_drafts") {
    await deleteIdBatch(
      job,
      () => prisma.channelDraft.findMany({ where: { userId }, select: { id: true }, take: BATCH }),
      (ids) => prisma.channelDraft.deleteMany({ where: { id: { in: ids } } }),
      "dm_drafts",
    );
    return;
  }
  if (job.phase === "dm_drafts") {
    await deleteIdBatch(
      job,
      () => prisma.dmDraft.findMany({ where: { userId }, select: { id: true }, take: BATCH }),
      (ids) => prisma.dmDraft.deleteMany({ where: { id: { in: ids } } }),
      "scheduled_messages",
    );
    return;
  }
  if (job.phase === "scheduled_messages") {
    await deleteIdBatch(
      job,
      () =>
        prisma.scheduledMessage.findMany({
          where: { authorId: userId },
          select: { id: true },
          take: BATCH,
        }),
      (ids) => prisma.scheduledMessage.deleteMany({ where: { id: { in: ids } } }),
      "notifications",
    );
    return;
  }
  if (job.phase === "notifications") {
    await deleteIdBatch(
      job,
      () => prisma.notification.findMany({ where: { userId }, select: { id: true }, take: BATCH }),
      (ids) => prisma.notification.deleteMany({ where: { id: { in: ids } } }),
      "channel_saved",
    );
    return;
  }
  if (job.phase === "channel_saved") {
    await deleteIdBatch(
      job,
      () =>
        prisma.channelSavedMessage.findMany({
          where: { userId },
          select: { id: true },
          take: BATCH,
        }),
      (ids) => prisma.channelSavedMessage.deleteMany({ where: { id: { in: ids } } }),
      "dm_saved",
    );
    return;
  }
  if (job.phase === "dm_saved") {
    await deleteIdBatch(
      job,
      () =>
        prisma.dmSavedMessage.findMany({ where: { userId }, select: { id: true }, take: BATCH }),
      (ids) => prisma.dmSavedMessage.deleteMany({ where: { id: { in: ids } } }),
      "channel_reactions",
    );
    return;
  }
  if (job.phase === "channel_reactions") {
    await deleteIdBatch(
      job,
      () =>
        prisma.messageReaction.findMany({ where: { userId }, select: { id: true }, take: BATCH }),
      (ids) => prisma.messageReaction.deleteMany({ where: { id: { in: ids } } }),
      "dm_reactions",
    );
    return;
  }
  if (job.phase === "dm_reactions") {
    await deleteIdBatch(
      job,
      () =>
        prisma.dmMessageReaction.findMany({ where: { userId }, select: { id: true }, take: BATCH }),
      (ids) => prisma.dmMessageReaction.deleteMany({ where: { id: { in: ids } } }),
      "thread_follows",
    );
    return;
  }
  if (job.phase === "thread_follows") {
    await deleteIdBatch(
      job,
      () =>
        prisma.threadParticipant.findMany({ where: { userId }, select: { id: true }, take: BATCH }),
      (ids) => prisma.threadParticipant.deleteMany({ where: { id: { in: ids } } }),
      "dm_thread_follows",
    );
    return;
  }
  if (job.phase === "dm_thread_follows") {
    await deleteIdBatch(
      job,
      () =>
        prisma.dmThreadFollower.findMany({ where: { userId }, select: { id: true }, take: BATCH }),
      (ids) => prisma.dmThreadFollower.deleteMany({ where: { id: { in: ids } } }),
      "dm_hides",
    );
    return;
  }
  if (job.phase === "dm_hides") {
    await deleteIdBatch(
      job,
      () => prisma.dmMessageHide.findMany({ where: { userId }, select: { id: true }, take: BATCH }),
      (ids) => prisma.dmMessageHide.deleteMany({ where: { id: { in: ids } } }),
      "dm_deliveries",
    );
    return;
  }
  if (job.phase === "dm_deliveries") {
    await deleteIdBatch(
      job,
      () => prisma.dmDelivery.findMany({ where: { userId }, select: { id: true }, take: BATCH }),
      (ids) => prisma.dmDelivery.deleteMany({ where: { id: { in: ids } } }),
      "emoji_usage",
    );
    return;
  }
  if (job.phase === "emoji_usage") {
    await deleteIdBatch(
      job,
      () =>
        prisma.userEmojiUsage.findMany({ where: { userId }, select: { id: true }, take: BATCH }),
      (ids) => prisma.userEmojiUsage.deleteMany({ where: { id: { in: ids } } }),
      "private_notes",
    );
    return;
  }
  if (job.phase === "private_notes") {
    await deleteIdBatch(
      job,
      () =>
        prisma.userPrivateNote.findMany({
          where: { ownerId: userId },
          select: { id: true },
          take: BATCH,
        }),
      (ids) => prisma.userPrivateNote.deleteMany({ where: { id: { in: ids } } }),
      "nicknames",
    );
    return;
  }
  if (job.phase === "nicknames") {
    await deleteIdBatch(
      job,
      () =>
        prisma.userNickname.findMany({
          where: { ownerId: userId },
          select: { id: true },
          take: BATCH,
        }),
      (ids) => prisma.userNickname.deleteMany({ where: { id: { in: ids } } }),
      "contacts",
    );
    return;
  }
  if (job.phase === "contacts") {
    await deleteIdBatch(
      job,
      () =>
        prisma.contactRelationship.findMany({
          where: { OR: [{ ownerId: userId }, { peerId: userId }] },
          select: { id: true },
          take: BATCH,
        }),
      (ids) => prisma.contactRelationship.deleteMany({ where: { id: { in: ids } } }),
      "blocks",
    );
    return;
  }
  if (job.phase === "blocks") {
    await deleteIdBatch(
      job,
      () =>
        prisma.userBlock.findMany({
          where: { OR: [{ blockerId: userId }, { blockedId: userId }] },
          select: { id: true },
          take: BATCH,
        }),
      (ids) => prisma.userBlock.deleteMany({ where: { id: { in: ids } } }),
      "channel_memberships",
    );
    return;
  }
  if (job.phase === "channel_memberships") {
    await deleteIdBatch(
      job,
      () => prisma.channelMember.findMany({ where: { userId }, select: { id: true }, take: BATCH }),
      (ids) => prisma.channelMember.deleteMany({ where: { id: { in: ids } } }),
      "workspace_memberships",
    );
    return;
  }
  if (job.phase === "workspace_memberships") {
    await deleteIdBatch(
      job,
      () =>
        prisma.workspaceMember.findMany({ where: { userId }, select: { id: true }, take: BATCH }),
      (ids) => prisma.workspaceMember.deleteMany({ where: { id: { in: ids } } }),
      "export_jobs",
    );
    return;
  }
  if (job.phase === "export_jobs") {
    const rows = await prisma.dataExportJob.findMany({
      where: { userId },
      select: { id: true, storageKey: true },
      take: BATCH,
    });
    if (rows.length) {
      await Promise.all(
        rows.map(({ storageKey }) =>
          storageKey
            ? getStorageAdapter()
                .deleteObject(storageKey)
                .catch(() => undefined)
            : undefined,
        ),
      );
      await prisma.dataExportJob.deleteMany({
        where: { id: { in: rows.map(({ id }) => id) } },
      });
      await updateLifecycleProgress(job.id, { incrementProcessedItems: rows.length });
      return;
    }
    await advance(job.id, "unlinked_media");
    return;
  }
  if (job.phase === "unlinked_media") {
    const rows = await prisma.mediaAttachment.findMany({
      where: {
        uploaderId: userId,
        deletedAt: null,
        messageLinks: { none: {} },
      },
      select: { id: true },
      take: BATCH,
    });
    if (rows.length > 0) {
      await prisma.mediaAttachment.updateMany({
        where: { id: { in: rows.map(({ id }) => id) } },
        data: {
          deletedAt: new Date(),
          retentionState: "pending_deletion",
          status: "pending_deletion",
        },
      });
      await updateLifecycleProgress(job.id, {
        incrementProcessedItems: rows.length,
        cursor: rows.at(-1)?.id ?? null,
      });
      return;
    }
    await advance(job.id, "audit_events");
    return;
  }
  if (job.phase === "audit_events") {
    const rows = await prisma.auditEvent.findMany({
      where: { actorId: userId },
      select: { id: true },
      take: BATCH,
    });
    if (rows.length > 0) {
      await prisma.auditEvent.updateMany({
        where: { id: { in: rows.map(({ id }) => id) } },
        data: { actorId: null },
      });
      await updateLifecycleProgress(job.id, { incrementProcessedItems: rows.length });
      return;
    }
    await advance(job.id, "security_audit");
    return;
  }
  if (job.phase === "security_audit") {
    const rows = await prisma.securityAuditLog.findMany({
      where: { userId },
      select: { id: true },
      take: BATCH,
    });
    if (rows.length > 0) {
      await prisma.securityAuditLog.updateMany({
        where: { id: { in: rows.map(({ id }) => id) } },
        data: { userId: null, ipAddress: null, userAgent: null },
      });
      await updateLifecycleProgress(job.id, { incrementProcessedItems: rows.length });
      return;
    }
    await advance(job.id, "anonymize");
    return;
  }
  if (job.phase === "anonymize") {
    const suffix = `${userId.slice(0, 8)}_${randomBytes(3).toString("hex")}`;
    const now = new Date();
    await prisma.$transaction([
      prisma.refreshToken.deleteMany({ where: { userId } }),
      prisma.userSession.deleteMany({ where: { userId } }),
      prisma.loginChallenge.deleteMany({ where: { userId } }),
      prisma.recoveryCode.deleteMany({ where: { userId } }),
      prisma.twoFactorSetupChallenge.deleteMany({ where: { userId } }),
      prisma.emailVerificationToken.deleteMany({ where: { userId } }),
      prisma.passwordResetToken.deleteMany({ where: { userId } }),
      prisma.userPreference.deleteMany({ where: { userId } }),
      prisma.notificationPreference.deleteMany({ where: { userId } }),
      prisma.instanceRoleAssignment.deleteMany({ where: { userId } }),
      prisma.user.update({
        where: { id: userId },
        data: {
          email: `${suffix}@deleted.invalid`,
          username: `deleted_${suffix}`,
          usernameNormalized: `deleted_${suffix}`,
          displayName: "Deleted user",
          passwordHash: await hashPassword(randomBytes(32).toString("base64url")),
          accountState: "anonymized",
          deletedAt: now,
          disabledAt: now,
          anonymizedAt: now,
          avatarUrl: null,
          jobTitle: null,
          phone: null,
          company: null,
          location: null,
          biography: null,
          profileBannerUrl: null,
          customStatus: null,
          statusExpiresAt: null,
          websiteUrl: null,
          socialLinks: [],
          recoveryEmail: null,
          pendingEmail: null,
          pendingEmailTokenHash: null,
          twoFactorEnabled: false,
          twoFactorSecretEncrypted: null,
        },
      }),
    ]);
    await advance(job.id, "finish");
    return;
  }
  if (job.phase === "finish") {
    await completeLifecycleJob(job.id, {
      result: "completed",
      identity: "anonymized",
      sharedMessages: "retained with anonymized author",
      linkedFiles: "retained according to message/workspace policy",
      unlinkedFiles: "scheduled for media deletion",
      auditRecords: "retained without direct user association",
      localDeviceData: "must be removed or preserved explicitly by each client device",
      backups:
        "Existing encrypted backups are not rewritten. Deleted personal data remains until the configured daily, weekly, and monthly backup retention windows expire.",
    });
  }
}
