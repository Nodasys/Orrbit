import type {
  AuthResultDTO,
  AuthTokensDTO,
  LoginInput,
  RegisterInput,
  UserDTO,
} from "@orrbit/shared";
import { prisma } from "../../lib/prisma.js";
import { hashPassword, verifyPassword } from "../../lib/password.js";
import {
  generateRefreshToken,
  hashRefreshToken,
  refreshTokenExpiry,
  signAccessToken,
} from "../../lib/tokens.js";
import {
  ConflictError,
  NotFoundError,
  UnauthorizedError,
} from "../../lib/errors.js";
import { toUserDTO } from "../../lib/mappers.js";

export interface SessionMetadata {
  name: string;
  userAgent?: string;
  platform?: string;
  ipAddress?: string;
}

/** Issue an access token and a persisted, rotating refresh token for a user. */
async function issueTokens(
  user: { id: string; email: string },
  metadata?: SessionMetadata,
  existingSessionId?: string,
): Promise<AuthTokensDTO> {
  const accessToken = signAccessToken({ sub: user.id, email: user.email });
  const { token: refreshToken, tokenHash } = generateRefreshToken();
  const sessionId =
    existingSessionId ??
    (
      await prisma.userSession.create({
        data: {
          userId: user.id,
          name: metadata?.name ?? "Unknown device",
          userAgent: metadata?.userAgent,
          platform: metadata?.platform,
          ipAddress: metadata?.ipAddress,
        },
        select: { id: true },
      })
    ).id;

  await prisma.refreshToken.create({
    data: {
      userId: user.id,
      sessionId,
      tokenHash,
      expiresAt: refreshTokenExpiry(),
    },
  });

  return { accessToken, refreshToken };
}

export async function register(
  input: RegisterInput,
  metadata: SessionMetadata,
): Promise<AuthResultDTO> {
  const existing = await prisma.user.findUnique({ where: { email: input.email } });
  if (existing) {
    throw new ConflictError("An account with this email already exists");
  }

  const passwordHash = await hashPassword(input.password);
  const user = await prisma.user.create({
    data: {
      email: input.email,
      displayName: input.displayName,
      passwordHash,
    },
  });

  const tokens = await issueTokens(user, metadata);
  await prisma.auditEvent.create({
    data: {
      actorId: user.id,
      action: "account.created",
      targetType: "user",
      targetId: user.id,
    },
  });
  return { user: toUserDTO(user), tokens };
}

export async function login(
  input: LoginInput,
  metadata: SessionMetadata,
): Promise<AuthResultDTO> {
  const user = await prisma.user.findUnique({ where: { email: input.email } });
  if (!user || user.deletedAt || user.disabledAt) {
    throw new UnauthorizedError("Invalid email or password");
  }

  const valid = await verifyPassword(user.passwordHash, input.password);
  if (!valid) {
    throw new UnauthorizedError("Invalid email or password");
  }

  const tokens = await issueTokens(user, metadata);
  await prisma.auditEvent.create({
    data: {
      actorId: user.id,
      action: "auth.login",
      targetType: "session",
      metadata: { ipAddress: metadata.ipAddress ?? null },
    },
  });
  return { user: toUserDTO(user), tokens };
}

/**
 * Rotate a refresh token: verify it exists, is not revoked/expired, revoke it,
 * and issue a fresh pair. Prevents reuse of leaked refresh tokens.
 */
export async function refresh(rawToken: string): Promise<AuthTokensDTO> {
  const tokenHash = hashRefreshToken(rawToken);
  const stored = await prisma.refreshToken.findUnique({
    where: { tokenHash },
    include: { user: true },
  });

  if (
    !stored ||
    stored.revokedAt ||
    stored.expiresAt < new Date() ||
    stored.user.deletedAt ||
    stored.user.disabledAt
  ) {
    throw new UnauthorizedError("Invalid or expired refresh token");
  }

  // Rotate: revoke the used token before issuing a new one.
  const revoked = await prisma.refreshToken.updateMany({
    where: { id: stored.id, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  if (revoked.count !== 1) {
    throw new UnauthorizedError("Refresh token has already been used");
  }

  if (stored.sessionId) {
    const session = await prisma.userSession.findFirst({
      where: { id: stored.sessionId, userId: stored.userId, revokedAt: null },
      select: { id: true },
    });
    if (!session) throw new UnauthorizedError("Session has been revoked");
    await prisma.userSession.update({
      where: { id: session.id },
      data: { lastActiveAt: new Date() },
    });
    return issueTokens(stored.user, undefined, session.id);
  }

  return issueTokens(stored.user, { name: "Migrated session" });
}

/** Revoke a specific refresh token (logout). Idempotent. */
export async function logout(rawToken: string): Promise<void> {
  const tokenHash = hashRefreshToken(rawToken);
  await prisma.refreshToken.updateMany({
    where: { tokenHash, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function getCurrentUser(userId: string): Promise<UserDTO> {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || user.deletedAt) {
    throw new NotFoundError("User not found");
  }
  return toUserDTO(user);
}
