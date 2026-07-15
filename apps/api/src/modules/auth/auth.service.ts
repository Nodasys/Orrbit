import { createHash, randomBytes } from "node:crypto";
import type {
  AuthResultDTO,
  AuthTokensDTO,
  Login2faInput,
  LoginInput,
  RegisterInput,
  UserDTO,
} from "@orrbit/shared";
import { normalizeUsernameForLookup, validateUsernameFormat } from "@orrbit/shared";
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
import { enforceRateLimit, rateLimitKey } from "../../lib/rate-limit.js";
import { recordSecurityAudit } from "../../lib/security-audit.js";
import * as emailVerification from "./email-verification.service.js";
import * as twoFactor from "./two-factor.service.js";
import { isPrismaUniqueViolation, mapPrismaUniqueViolation } from "../../lib/prisma-errors.js";
import { assignBuiltinRole } from "../instance-admin/instance-roles.seed.js";
import { BUILTIN_INSTANCE_ROLE_KEYS } from "@orrbit/shared";

export interface SessionMetadata {
  name: string;
  userAgent?: string;
  platform?: string;
  ipAddress?: string;
}

const LOGIN_CHALLENGE_TTL_MS = 5 * 60 * 1000;

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function generateChallengeToken(): string {
  return randomBytes(32).toString("base64url");
}

async function findUserByIdentifier(identifier: string) {
  const trimmed = identifier.trim();
  if (trimmed.includes("@")) {
    return prisma.user.findUnique({ where: { email: trimmed.toLowerCase() } });
  }
  return prisma.user.findUnique({
    where: { usernameNormalized: normalizeUsernameForLookup(trimmed) },
  });
}

async function resolveSessionId(
  userId: string,
  existingSessionId?: string | null,
  metadata?: SessionMetadata,
): Promise<string> {
  if (existingSessionId) {
    const session = await prisma.userSession.findFirst({
      where: { id: existingSessionId, userId, revokedAt: null },
      select: { id: true },
    });
    if (session) return session.id;
  }

  const activeSession = await prisma.userSession.findFirst({
    where: { userId, revokedAt: null },
    orderBy: { lastActiveAt: "desc" },
    select: { id: true },
  });
  if (activeSession) return activeSession.id;

  const session = await prisma.userSession.create({
    data: {
      userId,
      name: metadata?.name ?? "Unknown device",
      userAgent: metadata?.userAgent,
      platform: metadata?.platform,
      ipAddress: metadata?.ipAddress,
      expiresAt: refreshTokenExpiry(),
    },
    select: { id: true },
  });
  return session.id;
}

/** Issue an access token and a persisted, rotating refresh token for a user. */
async function issueTokens(
  user: { id: string; email: string },
  metadata?: SessionMetadata,
  existingSessionId?: string | null,
  replacedTokenId?: string,
): Promise<AuthTokensDTO> {
  const sessionId = await resolveSessionId(user.id, existingSessionId, metadata);
  const accessToken = signAccessToken({ sub: user.id, email: user.email });
  const { token: refreshToken, tokenHash } = generateRefreshToken();
  const expiresAt = refreshTokenExpiry();

  const created = await prisma.refreshToken.create({
    data: {
      userId: user.id,
      sessionId,
      tokenHash,
      expiresAt,
    },
    select: { id: true },
  });

  if (replacedTokenId) {
    await prisma.refreshToken.updateMany({
      where: { id: replacedTokenId, revokedAt: null },
      data: { revokedAt: new Date(), replacedByTokenId: created.id },
    });
  }

  await prisma.userSession.update({
    where: { id: sessionId },
    data: { lastActiveAt: new Date(), expiresAt },
  });

  if (metadata) {
    await prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });
  }

  return { accessToken, refreshToken, sessionId };
}

/** Issue auth tokens for the installation wizard after the initial administrator is created. */
export async function issueBootstrapTokens(
  userId: string,
  metadata?: SessionMetadata,
): Promise<AuthTokensDTO> {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  return issueTokens(user, metadata);
}

export async function register(
  input: RegisterInput,
  metadata: SessionMetadata,
): Promise<AuthResultDTO> {
  await enforceRateLimit(
    rateLimitKey("register", metadata.ipAddress ?? "unknown"),
    5,
    3600,
  );

  const validation = validateUsernameFormat(input.username);
  if (!validation.valid || !validation.canonicalUsername) {
    throw new ConflictError("Invalid username", {
      field: "username",
      code: validation.reason ?? "INVALID_USERNAME",
    });
  }

  const canonicalUsername = validation.canonicalUsername;

  const [emailTaken, usernameTaken] = await Promise.all([
    prisma.user.findUnique({ where: { email: input.email.toLowerCase() } }),
    prisma.user.findFirst({
      where: {
        OR: [{ username: canonicalUsername }, { usernameNormalized: canonicalUsername }],
      },
    }),
  ]);

  if (emailTaken) {
    throw new ConflictError("This email address is already in use.", {
      field: "email",
      code: "EMAIL_ALREADY_USED",
    });
  }
  if (usernameTaken) {
    throw new ConflictError("This username is already in use.", {
      field: "username",
      code: "USERNAME_ALREADY_USED",
    });
  }

  const passwordHash = await hashPassword(input.password);
  let user;
  try {
    user = await prisma.user.create({
      data: {
        email: input.email.toLowerCase(),
        username: canonicalUsername,
        usernameNormalized: canonicalUsername,
        displayName: canonicalUsername,
        passwordHash,
        emailVerified: false,
      },
    });
  } catch (error) {
    if (isPrismaUniqueViolation(error)) {
      const mapped = mapPrismaUniqueViolation(error);
      if (mapped) throw new ConflictError(mapped.message, { field: mapped.field, code: mapped.code });
    }
    throw error;
  }

  await assignBuiltinRole(user.id, BUILTIN_INSTANCE_ROLE_KEYS.MEMBER);

  await emailVerification.createAndSendVerificationEmail(user.id);

  await recordSecurityAudit({
    userId: user.id,
    action: "account.created",
    ipAddress: metadata.ipAddress,
    userAgent: metadata.userAgent,
  });

  return {
    user: toUserDTO(user),
    emailVerificationRequired: true,
  };
}

export async function login(
  input: LoginInput,
  metadata: SessionMetadata,
): Promise<AuthResultDTO> {
  const ipKey = metadata.ipAddress ?? "unknown";
  await enforceRateLimit(rateLimitKey("login-ip", ipKey), 20, 900);
  await enforceRateLimit(
    rateLimitKey("login-id", input.identifier.trim().toLowerCase()),
    10,
    900,
  );

  const user = await findUserByIdentifier(input.identifier);
  if (!user || user.deletedAt || user.disabledAt) {
    await recordSecurityAudit({
      action: "auth.login_failed",
      ipAddress: metadata.ipAddress,
      userAgent: metadata.userAgent,
      metadata: { identifier: input.identifier.trim() },
    });
    throw new UnauthorizedError("Invalid credentials");
  }

  const valid = await verifyPassword(user.passwordHash, input.password);
  if (!valid) {
    await recordSecurityAudit({
      userId: user.id,
      action: "auth.login_failed",
      ipAddress: metadata.ipAddress,
      userAgent: metadata.userAgent,
    });
    throw new UnauthorizedError("Invalid credentials");
  }

  if (user.twoFactorEnabled) {
    const rawChallenge = generateChallengeToken();
    const tokenHash = hashToken(rawChallenge);
    await prisma.loginChallenge.create({
      data: {
        userId: user.id,
        tokenHash,
        expiresAt: new Date(Date.now() + LOGIN_CHALLENGE_TTL_MS),
      },
    });

    await recordSecurityAudit({
      userId: user.id,
      action: "auth.login_2fa_required",
      ipAddress: metadata.ipAddress,
      userAgent: metadata.userAgent,
    });

    return {
      user: toUserDTO(user),
      requires2fa: true,
      challengeToken: rawChallenge,
    };
  }

  const tokens = await issueTokens(user, metadata);
  await recordSecurityAudit({
    userId: user.id,
    action: "auth.login",
    ipAddress: metadata.ipAddress,
    userAgent: metadata.userAgent,
    metadata: { sessionId: tokens.sessionId },
  });
  return { user: toUserDTO(user), tokens };
}

export async function completeLogin2fa(
  input: Login2faInput,
  metadata: SessionMetadata,
): Promise<AuthResultDTO> {
  await enforceRateLimit(
    rateLimitKey("login-2fa", metadata.ipAddress ?? "unknown"),
    15,
    900,
  );

  const tokenHash = hashToken(input.challengeToken);
  const challenge = await prisma.loginChallenge.findUnique({
    where: { tokenHash },
    include: { user: true },
  });

  if (
    !challenge ||
    challenge.expiresAt < new Date() ||
    challenge.user.deletedAt ||
    challenge.user.disabledAt
  ) {
    throw new UnauthorizedError("Invalid or expired login challenge");
  }

  const verified = await twoFactor.verifyLoginTwoFactor(
    challenge.userId,
    input.code,
  );
  if (!verified) {
    await recordSecurityAudit({
      userId: challenge.userId,
      action: "auth.login_2fa_failed",
      ipAddress: metadata.ipAddress,
      userAgent: metadata.userAgent,
    });
    throw new UnauthorizedError("Invalid authentication code");
  }

  await prisma.loginChallenge.delete({ where: { id: challenge.id } });

  const tokens = await issueTokens(challenge.user, metadata, challenge.sessionId);
  await recordSecurityAudit({
    userId: challenge.userId,
    action: "auth.login",
    ipAddress: metadata.ipAddress,
    userAgent: metadata.userAgent,
    metadata: { sessionId: tokens.sessionId, via2fa: true },
  });

  return { user: toUserDTO(challenge.user), tokens };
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

  if (stored.sessionId) {
    const session = await prisma.userSession.findFirst({
      where: { id: stored.sessionId, userId: stored.userId, revokedAt: null },
      select: { id: true },
    });
    if (!session) throw new UnauthorizedError("Session has been revoked");
  }

  return issueTokens(stored.user, undefined, stored.sessionId, stored.id);
}

/** Revoke a specific refresh token (logout). Idempotent. */
export async function logout(rawToken: string): Promise<void> {
  const tokenHash = hashRefreshToken(rawToken);
  const stored = await prisma.refreshToken.findUnique({
    where: { tokenHash },
    select: { sessionId: true },
  });

  await prisma.refreshToken.updateMany({
    where: { tokenHash, revokedAt: null },
    data: { revokedAt: new Date() },
  });

  if (stored?.sessionId) {
    const activeCount = await prisma.refreshToken.count({
      where: {
        sessionId: stored.sessionId,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
    });
    if (activeCount === 0) {
      await prisma.userSession.updateMany({
        where: { id: stored.sessionId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
  }
}

export async function getCurrentUser(userId: string): Promise<UserDTO> {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || user.deletedAt) {
    throw new NotFoundError("User not found");
  }
  return toUserDTO(user);
}
