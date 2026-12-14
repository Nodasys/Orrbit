import { createHash, randomBytes } from "node:crypto";
import type { UserDTO } from "@orrbit/shared";
import { emailChangeLink, sendEmail, verificationLink } from "../../lib/email.js";
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
  TooManyRequestsError,
  UnauthorizedError,
} from "../../lib/errors.js";
import { toUserDTO } from "../../lib/mappers.js";
import { verifyPassword } from "../../lib/password.js";
import { prisma } from "../../lib/prisma.js";
import { recordSecurityAudit } from "../../lib/security-audit.js";
import { notifyMemberJoined } from "../integrations/webhook.service.js";

const VERIFICATION_TTL_MS = 24 * 60 * 60 * 1000;
const EMAIL_CHANGE_TTL_MS = 24 * 60 * 60 * 1000;
const RESEND_COOLDOWN_MS = 60 * 1000;

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function generateToken(): string {
  return randomBytes(32).toString("base64url");
}

async function sendVerificationEmail(user: {
  id: string;
  email: string;
  username: string;
}): Promise<void> {
  const rawToken = generateToken();
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + VERIFICATION_TTL_MS);

  await prisma.emailVerificationToken.deleteMany({ where: { userId: user.id } });
  await prisma.emailVerificationToken.create({
    data: { userId: user.id, tokenHash, expiresAt },
  });

  const link = verificationLink(rawToken);
  await sendEmail({
    to: user.email,
    subject: "Verify your Orrbit email",
    text: `Hi ${user.username},\n\nVerify your email address by opening this link:\n${link}\n\nThis link expires in 24 hours.`,
    html: `<p>Hi ${user.username},</p><p><a href="${link}">Verify your email address</a></p><p>This link expires in 24 hours.</p>`,
  });
}

export async function createAndSendVerificationEmail(userId: string): Promise<void> {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || user.deletedAt) throw new NotFoundError("User not found");
  if (user.emailVerified) return;
  await sendVerificationEmail(user);
}

export async function verifyEmail(
  rawToken: string,
  audit?: { ipAddress?: string; userAgent?: string },
): Promise<UserDTO> {
  const tokenHash = hashToken(rawToken);
  const stored = await prisma.emailVerificationToken.findUnique({
    where: { tokenHash },
    include: { user: true },
  });

  if (!stored || stored.expiresAt < new Date()) {
    throw new BadRequestError("Invalid or expired verification token");
  }
  if (stored.usedAt && stored.user.emailVerified) {
    return toUserDTO(stored.user);
  }

  const now = new Date();
  const installation = await prisma.installation.findUnique({
    where: { id: "default" },
    select: { registrationPolicy: true },
  });
  const nextAccountState =
    installation?.registrationPolicy === "approval_required" ? "pending_approval" : "active";
  const verified = await prisma.$transaction(async (tx) => {
    let joinedWorkspaceId: string | null = null;
    const claim = await tx.emailVerificationToken.updateMany({
      where: { id: stored.id, usedAt: null, expiresAt: { gt: now } },
      data: { usedAt: now },
    });
    if (claim.count !== 1) {
      const current = await tx.user.findUnique({ where: { id: stored.userId } });
      if (current?.emailVerified) return { user: current, joinedWorkspaceId: null };
      throw new BadRequestError("Invalid or expired verification token");
    }
    const updated = await tx.user.update({
      where: { id: stored.userId },
      data: {
        emailVerified: true,
        emailVerifiedAt: now,
        accountState:
          stored.user.accountState === "pending_verification"
            ? nextAccountState
            : stored.user.accountState,
      },
    });
    if (nextAccountState === "active") {
      const operation = await tx.registrationOperation.findFirst({
        where: { userId: stored.userId, invitationId: { not: null } },
        orderBy: { createdAt: "desc" },
        include: { invitation: true },
      });
      if (operation?.invitation) {
        const invite = operation.invitation;
        const active =
          !invite.revokedAt &&
          (!invite.expiresAt || invite.expiresAt > now) &&
          (invite.maxUses === null || invite.usesCount < invite.maxUses);
        if (active) {
          const existing = await tx.workspaceMember.findUnique({
            where: {
              workspaceId_userId: {
                workspaceId: invite.workspaceId,
                userId: stored.userId,
              },
            },
          });
          if (!existing) {
            const consumed = await tx.workspaceInvite.updateMany({
              where: {
                id: invite.id,
                revokedAt: null,
                OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
                ...(invite.maxUses === null ? {} : { usesCount: { lt: invite.maxUses } }),
              },
              data: { usesCount: { increment: 1 } },
            });
            if (consumed.count === 1) {
              await tx.workspaceMember.create({
                data: { workspaceId: invite.workspaceId, userId: stored.userId, role: "member" },
              });
              joinedWorkspaceId = invite.workspaceId;
            }
          }
          const accepted =
            existing ||
            (await tx.workspaceMember.findUnique({
              where: {
                workspaceId_userId: {
                  workspaceId: invite.workspaceId,
                  userId: stored.userId,
                },
              },
            }));
          if (accepted) {
            await tx.workspaceInviteAcceptance.upsert({
              where: {
                inviteId_userId: { inviteId: invite.id, userId: stored.userId },
              },
              create: { inviteId: invite.id, userId: stored.userId },
              update: {},
            });
          }
        }
      }
    }
    return { user: updated, joinedWorkspaceId };
  });
  const user = verified.user;

  if (verified.joinedWorkspaceId) notifyMemberJoined(verified.joinedWorkspaceId, user.displayName);
  await recordSecurityAudit({
    userId: user.id,
    action: "account.email_verified",
    ipAddress: audit?.ipAddress,
    userAgent: audit?.userAgent,
  });

  return toUserDTO(user);
}

export async function resendVerificationEmail(
  email: string,
  audit?: { ipAddress?: string; userAgent?: string },
): Promise<void> {
  const user = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });
  if (!user || user.deletedAt) {
    // Do not reveal whether the email exists.
    return;
  }
  if (user.emailVerified) return;

  const latest = await prisma.emailVerificationToken.findFirst({
    where: { userId: user.id, usedAt: null },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  });
  if (latest && latest.createdAt.getTime() > Date.now() - RESEND_COOLDOWN_MS) {
    throw new TooManyRequestsError("Wait a moment before requesting another email");
  }

  await sendVerificationEmail(user);
  await recordSecurityAudit({
    userId: user.id,
    action: "account.email_verification_resent",
    ipAddress: audit?.ipAddress,
    userAgent: audit?.userAgent,
  });
}

export async function requestEmailChange(
  userId: string,
  newEmail: string,
  password: string,
  audit?: { ipAddress?: string; userAgent?: string },
): Promise<void> {
  const user = await prisma.user.findFirst({
    where: { id: userId, deletedAt: null, disabledAt: null },
  });
  if (!user) throw new NotFoundError("User not found");

  if (!(await verifyPassword(user.passwordHash, password))) {
    throw new UnauthorizedError("Password is incorrect");
  }

  const normalizedEmail = newEmail.toLowerCase();
  if (normalizedEmail === user.email) {
    throw new BadRequestError("New email must differ from current email");
  }

  const existing = await prisma.user.findUnique({ where: { email: normalizedEmail } });
  if (existing) {
    throw new ConflictError("An account with this email already exists");
  }

  const rawToken = generateToken();
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + EMAIL_CHANGE_TTL_MS);

  await prisma.user.update({
    where: { id: userId },
    data: {
      pendingEmail: normalizedEmail,
      pendingEmailTokenHash: tokenHash,
      pendingEmailExpiresAt: expiresAt,
    },
  });

  const link = emailChangeLink(rawToken);
  await sendEmail({
    to: normalizedEmail,
    subject: "Confirm your new Orrbit email",
    text: `Confirm your new email address by opening this link:\n${link}\n\nThis link expires in 24 hours.`,
    html: `<p><a href="${link}">Confirm your new email address</a></p><p>This link expires in 24 hours.</p>`,
  });

  await recordSecurityAudit({
    userId,
    action: "account.email_change_requested",
    ipAddress: audit?.ipAddress,
    userAgent: audit?.userAgent,
    metadata: { pendingEmail: normalizedEmail },
  });
}

export async function confirmEmailChange(
  rawToken: string,
  audit?: { ipAddress?: string; userAgent?: string },
): Promise<UserDTO> {
  const tokenHash = hashToken(rawToken);
  const user = await prisma.user.findFirst({
    where: {
      pendingEmailTokenHash: tokenHash,
      pendingEmailExpiresAt: { gt: new Date() },
      deletedAt: null,
    },
  });

  if (!user || !user.pendingEmail) {
    throw new BadRequestError("Invalid or expired email change token");
  }

  const pendingEmail = user.pendingEmail;
  const existing = await prisma.user.findUnique({ where: { email: pendingEmail } });
  if (existing && existing.id !== user.id) {
    throw new ConflictError("An account with this email already exists");
  }

  const updated = await prisma.user.update({
    where: { id: user.id },
    data: {
      email: pendingEmail,
      emailVerified: true,
      emailVerifiedAt: new Date(),
      pendingEmail: null,
      pendingEmailTokenHash: null,
      pendingEmailExpiresAt: null,
    },
  });

  await recordSecurityAudit({
    userId: user.id,
    action: "account.email_changed",
    ipAddress: audit?.ipAddress,
    userAgent: audit?.userAgent,
    metadata: { newEmail: pendingEmail },
  });

  return toUserDTO(updated);
}
