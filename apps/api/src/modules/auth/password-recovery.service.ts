import { createHash, randomBytes } from "node:crypto";
import { smtpConfigured } from "../../config/env.js";
import { passwordResetLink, sendEmail } from "../../lib/email.js";
import { BadRequestError } from "../../lib/errors.js";
import { hashPassword } from "../../lib/password.js";
import { prisma } from "../../lib/prisma.js";
import { recordSecurityAudit } from "../../lib/security-audit.js";

const RESET_TTL_MS = 60 * 60 * 1000;

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function requestPasswordReset(
  emailInput: string,
  audit?: { ipAddress?: string; userAgent?: string },
): Promise<{ deliveryAvailable: boolean }> {
  if (!smtpConfigured) return { deliveryAvailable: false };

  const email = emailInput.trim().toLowerCase();
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || user.deletedAt || user.accountState === "deleted") {
    // Enumeration-safe: callers receive the same response for unknown addresses.
    return { deliveryAvailable: true };
  }

  const token = randomBytes(32).toString("base64url");
  await prisma.$transaction([
    prisma.passwordResetToken.deleteMany({ where: { userId: user.id, usedAt: null } }),
    prisma.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash: hashToken(token),
        expiresAt: new Date(Date.now() + RESET_TTL_MS),
      },
    }),
  ]);

  const link = passwordResetLink(token);
  await sendEmail({
    to: user.email,
    subject: "Reset your Orrbit password",
    text: `Reset your Orrbit password by opening this link:\n${link}\n\nThis link expires in one hour. If you did not request this, you can ignore this email.`,
    html: `<p><a href="${link}">Reset your Orrbit password</a></p><p>This link expires in one hour. If you did not request this, you can ignore this email.</p>`,
  });
  await recordSecurityAudit({
    userId: user.id,
    action: "account.password_reset_requested",
    ipAddress: audit?.ipAddress,
    userAgent: audit?.userAgent,
  });
  return { deliveryAvailable: true };
}

export async function confirmPasswordReset(
  rawToken: string,
  password: string,
  audit?: { ipAddress?: string; userAgent?: string },
): Promise<void> {
  const tokenHash = hashToken(rawToken);
  const stored = await prisma.passwordResetToken.findUnique({
    where: { tokenHash },
    include: { user: true },
  });
  if (
    !stored ||
    stored.usedAt ||
    stored.expiresAt <= new Date() ||
    stored.user.deletedAt ||
    stored.user.accountState === "deleted"
  ) {
    throw new BadRequestError("Invalid or expired password reset token", {
      code: "PASSWORD_RESET_TOKEN_INVALID",
    });
  }

  const passwordHash = await hashPassword(password);
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    const claim = await tx.passwordResetToken.updateMany({
      where: { id: stored.id, usedAt: null, expiresAt: { gt: now } },
      data: { usedAt: now },
    });
    if (claim.count !== 1) {
      throw new BadRequestError("Invalid or expired password reset token", {
        code: "PASSWORD_RESET_TOKEN_INVALID",
      });
    }
    await tx.user.update({
      where: { id: stored.userId },
      data: { passwordHash },
    });
    await tx.refreshToken.updateMany({
      where: { userId: stored.userId, revokedAt: null },
      data: { revokedAt: now },
    });
    await tx.userSession.updateMany({
      where: { userId: stored.userId, revokedAt: null },
      data: { revokedAt: now },
    });
  });
  await recordSecurityAudit({
    userId: stored.userId,
    action: "account.password_reset_completed",
    ipAddress: audit?.ipAddress,
    userAgent: audit?.userAgent,
  });
}
