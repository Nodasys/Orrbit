import { createHash, randomBytes } from "node:crypto";
import { generateSecret, generateURI, verifySync } from "otplib";
import type { UserDTO } from "@orrbit/shared";
import { prisma } from "../../lib/prisma.js";
import { env } from "../../config/env.js";
import {
  decryptString,
  encryptString,
  type EncryptedPayload,
} from "../../lib/encryption.js";
import {
  BadRequestError,
  NotFoundError,
  UnauthorizedError,
} from "../../lib/errors.js";
import { verifyPassword } from "../../lib/password.js";
import { recordSecurityAudit } from "../../lib/security-audit.js";
import { toUserDTO } from "../../lib/mappers.js";

const SETUP_CHALLENGE_TTL_MS = 10 * 60 * 1000;
const RECOVERY_CODE_COUNT = 10;

function hashToken(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function serializeEncrypted(payload: EncryptedPayload): string {
  return JSON.stringify(payload);
}

function parseEncrypted(value: string): EncryptedPayload {
  return JSON.parse(value) as EncryptedPayload;
}

function generateRecoveryCodes(): string[] {
  return Array.from({ length: RECOVERY_CODE_COUNT }, () =>
    randomBytes(5).toString("hex").slice(0, 10).toUpperCase(),
  );
}

function verifyTotp(secret: string, code: string): boolean {
  const result = verifySync({ secret, token: code });
  return result.valid;
}

async function requireActiveUser(userId: string) {
  const user = await prisma.user.findFirst({
    where: { id: userId, deletedAt: null, disabledAt: null },
  });
  if (!user) throw new NotFoundError("User not found");
  return user;
}

export async function setupTwoFactor(
  userId: string,
  password: string,
  audit?: { ipAddress?: string; userAgent?: string },
): Promise<{ otpauthUri: string; secret: string }> {
  const user = await requireActiveUser(userId);
  if (user.twoFactorEnabled) {
    throw new BadRequestError("Two-factor authentication is already enabled");
  }
  if (!(await verifyPassword(user.passwordHash, password))) {
    throw new UnauthorizedError("Password is incorrect");
  }

  const secret = generateSecret();
  const encrypted = serializeEncrypted(encryptString(secret));
  const expiresAt = new Date(Date.now() + SETUP_CHALLENGE_TTL_MS);

  await prisma.twoFactorSetupChallenge.deleteMany({ where: { userId } });
  await prisma.twoFactorSetupChallenge.create({
    data: { userId, secretEncrypted: encrypted, expiresAt },
  });

  const otpauthUri = generateURI({
    issuer: env.TOTP_ISSUER,
    label: user.email,
    secret,
  });

  await recordSecurityAudit({
    userId,
    action: "security.2fa_setup_started",
    ipAddress: audit?.ipAddress,
    userAgent: audit?.userAgent,
  });

  return { otpauthUri, secret };
}

export async function verifyAndEnableTwoFactor(
  userId: string,
  code: string,
  audit?: { ipAddress?: string; userAgent?: string },
): Promise<{ user: UserDTO; recoveryCodes: string[] }> {
  const user = await requireActiveUser(userId);
  if (user.twoFactorEnabled) {
    throw new BadRequestError("Two-factor authentication is already enabled");
  }

  const challenge = await prisma.twoFactorSetupChallenge.findFirst({
    where: { userId, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: "desc" },
  });
  if (!challenge) {
    throw new BadRequestError("Two-factor setup has expired. Start setup again.");
  }

  const secret = decryptString(parseEncrypted(challenge.secretEncrypted));
  if (!verifyTotp(secret, code)) {
    throw new UnauthorizedError("Invalid authentication code");
  }

  const recoveryCodes = generateRecoveryCodes();
  const encryptedSecret = serializeEncrypted(encryptString(secret));

  const updated = await prisma.$transaction(async (tx) => {
    await tx.twoFactorSetupChallenge.deleteMany({ where: { userId } });
    await tx.recoveryCode.deleteMany({ where: { userId } });
    await tx.recoveryCode.createMany({
      data: recoveryCodes.map((recoveryCode) => ({
        userId,
        codeHash: hashToken(recoveryCode),
      })),
    });
    return tx.user.update({
      where: { id: userId },
      data: {
        twoFactorEnabled: true,
        twoFactorSecretEncrypted: encryptedSecret,
      },
    });
  });

  await recordSecurityAudit({
    userId,
    action: "security.2fa_enabled",
    ipAddress: audit?.ipAddress,
    userAgent: audit?.userAgent,
  });

  return { user: toUserDTO(updated), recoveryCodes };
}

export async function disableTwoFactor(
  userId: string,
  password: string,
  code: string,
  audit?: { ipAddress?: string; userAgent?: string },
): Promise<UserDTO> {
  const user = await requireActiveUser(userId);
  if (!user.twoFactorEnabled || !user.twoFactorSecretEncrypted) {
    throw new BadRequestError("Two-factor authentication is not enabled");
  }
  if (!(await verifyPassword(user.passwordHash, password))) {
    throw new UnauthorizedError("Password is incorrect");
  }

  const secret = decryptString(parseEncrypted(user.twoFactorSecretEncrypted));
  const totpValid = verifyTotp(secret, code);
  const recoveryValid = totpValid
    ? false
    : await consumeRecoveryCode(userId, code);

  if (!totpValid && !recoveryValid) {
    throw new UnauthorizedError("Invalid authentication code");
  }

  const updated = await prisma.$transaction(async (tx) => {
    await tx.recoveryCode.deleteMany({ where: { userId } });
    await tx.twoFactorSetupChallenge.deleteMany({ where: { userId } });
    return tx.user.update({
      where: { id: userId },
      data: {
        twoFactorEnabled: false,
        twoFactorSecretEncrypted: null,
      },
    });
  });

  await recordSecurityAudit({
    userId,
    action: "security.2fa_disabled",
    ipAddress: audit?.ipAddress,
    userAgent: audit?.userAgent,
  });

  return toUserDTO(updated);
}

async function consumeRecoveryCode(userId: string, code: string): Promise<boolean> {
  const codeHash = hashToken(code.trim().toUpperCase());
  const stored = await prisma.recoveryCode.findFirst({
    where: { userId, codeHash, usedAt: null },
  });
  if (!stored) return false;
  await prisma.recoveryCode.update({
    where: { id: stored.id },
    data: { usedAt: new Date() },
  });
  return true;
}

export async function verifyLoginTwoFactor(
  userId: string,
  code: string,
): Promise<boolean> {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user?.twoFactorEnabled || !user.twoFactorSecretEncrypted) return false;

  const secret = decryptString(parseEncrypted(user.twoFactorSecretEncrypted));
  if (verifyTotp(secret, code)) return true;
  return consumeRecoveryCode(userId, code);
}

export async function regenerateRecoveryCodes(
  userId: string,
  password: string,
  audit?: { ipAddress?: string; userAgent?: string },
): Promise<string[]> {
  const user = await requireActiveUser(userId);
  if (!user.twoFactorEnabled) {
    throw new BadRequestError("Two-factor authentication is not enabled");
  }
  if (!(await verifyPassword(user.passwordHash, password))) {
    throw new UnauthorizedError("Password is incorrect");
  }

  const recoveryCodes = generateRecoveryCodes();
  await prisma.$transaction(async (tx) => {
    await tx.recoveryCode.deleteMany({ where: { userId } });
    await tx.recoveryCode.createMany({
      data: recoveryCodes.map((recoveryCode) => ({
        userId,
        codeHash: hashToken(recoveryCode),
      })),
    });
  });

  await recordSecurityAudit({
    userId,
    action: "security.2fa_recovery_codes_regenerated",
    ipAddress: audit?.ipAddress,
    userAgent: audit?.userAgent,
  });

  return recoveryCodes;
}
