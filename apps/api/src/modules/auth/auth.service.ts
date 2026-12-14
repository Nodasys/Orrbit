import { createHash, randomBytes } from "node:crypto";
import type {
  AuthResultDTO,
  AuthTokensDTO,
  Login2faInput,
  LoginInput,
  RegisterInput,
  UserDTO,
} from "@orrbit/shared";
import {
  AUTH_ERROR_CODES,
  BUILTIN_INSTANCE_ROLE_KEYS,
  normalizeUsernameForLookup,
  validateUsernameFormat,
} from "@orrbit/shared";
import type { User } from "@prisma/client";
import { smtpConfigured } from "../../config/env.js";
import { AppError, ConflictError, NotFoundError, UnauthorizedError } from "../../lib/errors.js";
import { toUserDTO } from "../../lib/mappers.js";
import { hashPassword, verifyPassword } from "../../lib/password.js";
import { prisma } from "../../lib/prisma.js";
import { isPrismaUniqueViolation, mapPrismaUniqueViolation } from "../../lib/prisma-errors.js";
import { enforceRateLimit, rateLimitKey } from "../../lib/rate-limit.js";
import { recordSecurityAudit } from "../../lib/security-audit.js";
import {
  generateRefreshToken,
  hashRefreshToken,
  refreshTokenExpiry,
  signAccessToken,
} from "../../lib/tokens.js";
import { getBuiltinRoleId } from "../instance-admin/instance-roles.seed.js";
import { notifyMemberJoined } from "../integrations/webhook.service.js";
import { hashInviteToken } from "../workspaces/invite.service.js";
import * as emailVerification from "./email-verification.service.js";
import * as twoFactor from "./two-factor.service.js";

export interface SessionMetadata {
  name: string;
  userAgent?: string;
  platform?: string;
  ipAddress?: string;
}

const LOGIN_CHALLENGE_TTL_MS = 5 * 60 * 1000;
const CURRENT_TERMS_VERSION = "2026-07";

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
  const normalized = normalizeUsernameForLookup(trimmed);
  return prisma.user.findFirst({
    where: { OR: [{ username: normalized }, { usernameNormalized: normalized }] },
  });
}

async function resolveSessionId(
  userId: string,
  existingSessionId?: string | null,
  metadata?: SessionMetadata,
): Promise<string> {
  // Refresh path: reuse the caller's session. Interactive login always creates a new session.
  if (existingSessionId) {
    const session = await prisma.userSession.findFirst({
      where: { id: existingSessionId, userId, revokedAt: null },
      select: { id: true },
    });
    if (session) return session.id;
  }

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
  const accessToken = signAccessToken({ sub: user.id, email: user.email, sid: sessionId });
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
  await enforceRateLimit(rateLimitKey("register", metadata.ipAddress ?? "unknown"), 5, 3600);

  const email = input.email.trim().toLowerCase();
  const existingOperation = await prisma.registrationOperation.findUnique({
    where: { operationKey: input.operationKey },
    include: { user: true, invitation: true },
  });
  if (existingOperation) {
    if (existingOperation.email !== email) {
      throw new ConflictError("This registration request belongs to another email address", {
        code: AUTH_ERROR_CODES.REGISTRATION_OPERATION_CONFLICT,
      });
    }
    if (existingOperation.user && existingOperation.status === "completed") {
      return registrationResult(
        existingOperation.user,
        metadata,
        existingOperation.invitation?.workspaceId,
      );
    }
    throw new ConflictError("Registration is already in progress", {
      code: AUTH_ERROR_CODES.REGISTRATION_IN_PROGRESS,
    });
  }

  const installation = await prisma.installation.findUnique({
    where: { id: "default" },
    select: { registrationPolicy: true },
  });
  const registrationPolicy = installation?.registrationPolicy ?? "open";
  if (registrationPolicy === "disabled") {
    throw new AppError(
      403,
      AUTH_ERROR_CODES.REGISTRATION_DISABLED,
      "Registration is disabled for this instance",
    );
  }

  const invitation = input.invitationToken
    ? await prisma.workspaceInvite.findFirst({
        where: {
          OR: [{ code: hashInviteToken(input.invitationToken) }, { code: input.invitationToken }],
        },
        select: {
          id: true,
          workspaceId: true,
          expiresAt: true,
          revokedAt: true,
          maxUses: true,
          usesCount: true,
          workspace: { select: { deletedAt: true } },
        },
      })
    : null;
  const inviteActive = Boolean(
    invitation &&
      !invitation.workspace.deletedAt &&
      !invitation.revokedAt &&
      (!invitation.expiresAt || invitation.expiresAt > new Date()) &&
      (invitation.maxUses === null || invitation.usesCount < invitation.maxUses),
  );
  if (input.invitationToken && !inviteActive) {
    throw new AppError(
      400,
      AUTH_ERROR_CODES.INVITATION_INVALID,
      "This invitation is invalid or expired",
    );
  }
  if (registrationPolicy === "invitation_only" && !inviteActive) {
    throw new AppError(
      403,
      AUTH_ERROR_CODES.INVITATION_REQUIRED,
      "A valid invitation is required to create an account",
    );
  }

  const validation = validateUsernameFormat(input.username);
  if (!validation.valid || !validation.canonicalUsername) {
    throw new ConflictError("Invalid username", {
      field: "username",
      code: validation.reason ?? "INVALID_USERNAME",
    });
  }

  const canonicalUsername = validation.canonicalUsername;

  const [emailTaken, usernameTaken] = await Promise.all([
    prisma.user.findUnique({ where: { email } }),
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
  const accountState = smtpConfigured
    ? "pending_verification"
    : registrationPolicy === "approval_required"
      ? "pending_approval"
      : "active";
  const memberRoleId = await getBuiltinRoleId(BUILTIN_INSTANCE_ROLE_KEYS.MEMBER);
  let user: User;
  let newlyCreated = true;
  try {
    user = await prisma.$transaction(
      async (tx) => {
        await tx.registrationOperation.create({
          data: {
            operationKey: input.operationKey,
            email,
            invitationId: inviteActive ? invitation?.id : null,
            expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
          },
        });
        const created = await tx.user.create({
          data: {
            email,
            username: canonicalUsername,
            usernameNormalized: canonicalUsername,
            displayName: input.displayName.trim(),
            passwordHash,
            emailVerified: false,
            emailVerifiedAt: null,
            accountState,
            termsAcceptedAt: new Date(),
            termsVersion: CURRENT_TERMS_VERSION,
          },
        });
        await tx.instanceRoleAssignment.create({
          data: { userId: created.id, roleId: memberRoleId },
        });
        if (inviteActive && accountState === "active" && invitation) {
          const consumed = await tx.workspaceInvite.updateMany({
            where: {
              id: invitation.id,
              revokedAt: null,
              OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
              ...(invitation.maxUses === null ? {} : { usesCount: { lt: invitation.maxUses } }),
            },
            data: { usesCount: { increment: 1 } },
          });
          if (consumed.count !== 1) {
            throw new AppError(
              400,
              AUTH_ERROR_CODES.INVITATION_INVALID,
              "This invitation is invalid or expired",
            );
          }
          await tx.workspaceMember.create({
            data: { workspaceId: invitation.workspaceId, userId: created.id, role: "member" },
          });
          await tx.workspaceInviteAcceptance.create({
            data: { inviteId: invitation.id, userId: created.id },
          });
        }
        await tx.registrationOperation.update({
          where: { operationKey: input.operationKey },
          data: { userId: created.id, status: "completed" },
        });
        return created;
      },
      { isolationLevel: "Serializable" },
    );
  } catch (error) {
    if (isPrismaUniqueViolation(error)) {
      const replay = await prisma.registrationOperation.findUnique({
        where: { operationKey: input.operationKey },
        include: { user: true },
      });
      if (replay?.user && replay.email === email && replay.status === "completed") {
        user = replay.user;
        newlyCreated = false;
      } else {
        const mapped = mapPrismaUniqueViolation(error);
        if (mapped) {
          throw new ConflictError(mapped.message, {
            field: mapped.field,
            code: mapped.code,
          });
        }
        throw error;
      }
    } else {
      throw error;
    }
  }

  if (smtpConfigured && newlyCreated) {
    await emailVerification.createAndSendVerificationEmail(user.id);
  }

  if (newlyCreated) {
    await recordSecurityAudit({
      userId: user.id,
      action: "account.created",
      ipAddress: metadata.ipAddress,
      userAgent: metadata.userAgent,
    });
    if (inviteActive && accountState === "active" && invitation?.workspaceId) {
      notifyMemberJoined(invitation.workspaceId, user.displayName);
    }
  }

  return registrationResult(user, metadata, inviteActive ? invitation?.workspaceId : undefined);
}

async function registrationResult(
  user: User,
  metadata: SessionMetadata,
  invitationWorkspaceId?: string,
): Promise<AuthResultDTO> {
  if (user.accountState === "pending_verification") {
    return {
      user: toUserDTO(user),
      emailVerificationRequired: true,
      invitationWorkspaceId,
    };
  }
  if (user.accountState === "pending_approval") {
    return { user: toUserDTO(user), pendingApproval: true, invitationWorkspaceId };
  }
  const tokens = await issueTokens(user, metadata);
  return { user: toUserDTO(user), tokens, invitationWorkspaceId };
}

export async function login(input: LoginInput, metadata: SessionMetadata): Promise<AuthResultDTO> {
  const ipKey = metadata.ipAddress ?? "unknown";
  await enforceRateLimit(rateLimitKey("login-ip", ipKey), 20, 900);
  await enforceRateLimit(rateLimitKey("login-id", input.identifier.trim().toLowerCase()), 10, 900);

  const user = await findUserByIdentifier(input.identifier);
  if (!user || user.deletedAt || user.accountState === "deleted") {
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

  assertAccountCanAuthenticate(user);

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
      user: {
        id: user.id,
        email: "",
        displayName: user.displayName ?? "Orrbit user",
        username: null,
        avatarUrl: null,
        jobTitle: null,
        phone: null,
        company: null,
        location: null,
        emailVerified: false,
        twoFactorEnabled: true,
        usernameChangeAvailableAt: null,
        accountState: user.accountState,
        onboardingVersion: 0,
        onboardingCompletedAt: null,
        createdAt: user.createdAt.toISOString(),
      },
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
  await enforceRateLimit(rateLimitKey("login-2fa", metadata.ipAddress ?? "unknown"), 15, 900);

  const tokenHash = hashToken(input.challengeToken);
  const challenge = await prisma.loginChallenge.findUnique({
    where: { tokenHash },
    include: { user: true },
  });

  if (!challenge || challenge.expiresAt < new Date() || challenge.user.deletedAt) {
    throw new UnauthorizedError("Invalid or expired login challenge");
  }
  assertAccountCanAuthenticate(challenge.user);

  const verified = await twoFactor.verifyLoginTwoFactor(challenge.userId, input.code);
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

function assertAccountCanAuthenticate(user: User): void {
  if (user.deletedAt || user.accountState === "deleted" || user.accountState === "anonymized") {
    throw new UnauthorizedError("Invalid credentials");
  }
  if (user.accountState === "deletion_pending") {
    throw new AppError(
      403,
      "ACCOUNT_DELETION_PENDING",
      "Account deletion is pending; use the cancellation flow to restore access",
    );
  }
  if (user.accountState === "suspended") {
    throw new AppError(403, AUTH_ERROR_CODES.ACCOUNT_DISABLED, "This account is suspended");
  }
  if (user.disabledAt || user.accountState === "disabled") {
    throw new AppError(403, AUTH_ERROR_CODES.ACCOUNT_DISABLED, "This account has been disabled");
  }
  if (user.accountState === "locked") {
    throw new AppError(423, AUTH_ERROR_CODES.ACCOUNT_LOCKED, "This account is temporarily locked");
  }
  if (user.accountState === "pending_verification") {
    throw new AppError(
      403,
      AUTH_ERROR_CODES.EMAIL_VERIFICATION_REQUIRED,
      "Verify your email address before signing in",
    );
  }
  if (user.accountState === "pending_approval") {
    throw new AppError(
      403,
      AUTH_ERROR_CODES.ACCOUNT_PENDING_APPROVAL,
      "This account is waiting for approval",
    );
  }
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

  if (!stored || stored.expiresAt < new Date() || stored.user.deletedAt || stored.user.disabledAt) {
    throw new UnauthorizedError("Invalid or expired refresh token");
  }
  if (stored.revokedAt) {
    if (stored.sessionId) {
      const now = new Date();
      await prisma.$transaction([
        prisma.refreshToken.updateMany({
          where: { userId: stored.userId, sessionId: stored.sessionId, revokedAt: null },
          data: { revokedAt: now },
        }),
        prisma.userSession.updateMany({
          where: { id: stored.sessionId, userId: stored.userId, revokedAt: null },
          data: { revokedAt: now },
        }),
      ]);
    }
    throw new UnauthorizedError("Refresh token reuse detected; session revoked");
  }

  if (stored.sessionId) {
    const session = await prisma.userSession.findFirst({
      where: { id: stored.sessionId, userId: stored.userId, revokedAt: null },
      select: { id: true },
    });
    if (!session) throw new UnauthorizedError("Session has been revoked");
  }

  const claimed = await prisma.refreshToken.updateMany({
    where: { id: stored.id, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  if (claimed.count !== 1) {
    if (stored.sessionId) {
      const now = new Date();
      await prisma.$transaction([
        prisma.refreshToken.updateMany({
          where: { userId: stored.userId, sessionId: stored.sessionId, revokedAt: null },
          data: { revokedAt: now },
        }),
        prisma.userSession.updateMany({
          where: { id: stored.sessionId, userId: stored.userId, revokedAt: null },
          data: { revokedAt: now },
        }),
      ]);
    }
    throw new UnauthorizedError("Refresh token has already been used");
  }
  return issueTokens(stored.user, undefined, stored.sessionId);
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

export async function completeOnboarding(userId: string, version: number): Promise<UserDTO> {
  const user = await prisma.user.update({
    where: { id: userId },
    data: {
      onboardingVersion: version,
      onboardingCompletedAt: new Date(),
    },
  });
  return toUserDTO(user);
}
