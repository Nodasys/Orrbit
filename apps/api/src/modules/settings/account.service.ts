import type {
  ChangePasswordInput,
  ProfileDTO,
  UpdateProfileInput,
} from "@orrbit/shared";
import { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from "../../lib/errors.js";
import { hashPassword, verifyPassword } from "../../lib/password.js";
import { toUserDTO } from "../../lib/mappers.js";
import { recordAuditEvent } from "./audit.service.js";
import { emitProfileUpdated } from "../../websocket/emitter.js";

export function toProfileDTO(user: {
  id: string;
  email: string;
  displayName: string | null;
  username: string | null;
  avatarUrl: string | null;
  jobTitle: string | null;
  phone: string | null;
  company: string | null;
  location: string | null;
  emailVerified?: boolean;
  twoFactorEnabled?: boolean;
  usernameChangeAvailableAt?: Date | null;
  biography: string | null;
  profileBannerUrl: string | null;
  customStatus: string | null;
  statusExpiresAt: Date | null;
  timeZone: string | null;
  websiteUrl: string | null;
  socialLinks: Prisma.JsonValue;
  recoveryEmail: string | null;
  pendingEmail?: string | null;
  disabledAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}): ProfileDTO {
  return {
    ...toUserDTO(user),
    biography: user.biography,
    profileBannerUrl: user.profileBannerUrl,
    customStatus: user.customStatus,
    timeZone: user.timeZone,
    websiteUrl: user.websiteUrl,
    recoveryEmail: user.recoveryEmail,
    pendingEmail: user.pendingEmail ?? null,
    socialLinks: Array.isArray(user.socialLinks)
      ? user.socialLinks.filter((value): value is string => typeof value === "string")
      : [],
    statusExpiresAt: user.statusExpiresAt?.toISOString() ?? null,
    disabledAt: user.disabledAt?.toISOString() ?? null,
    updatedAt: user.updatedAt.toISOString(),
  };
}

async function requireActiveUser(userId: string) {
  const user = await prisma.user.findFirst({
    where: { id: userId, deletedAt: null, disabledAt: null },
  });
  if (!user) throw new NotFoundError("User not found");
  return user;
}

export async function getProfile(userId: string): Promise<ProfileDTO> {
  return toProfileDTO(await requireActiveUser(userId));
}

export async function updateProfile(
  userId: string,
  input: UpdateProfileInput,
): Promise<ProfileDTO> {
  await requireActiveUser(userId);
  const { username: _username, email: _email, ...profileFields } = input;
  try {
    const user = await prisma.user.update({
      where: { id: userId },
      data: {
        ...profileFields,
        socialLinks: input.socialLinks,
        statusExpiresAt:
          input.statusExpiresAt === undefined
            ? undefined
            : input.statusExpiresAt
              ? new Date(input.statusExpiresAt)
              : null,
      },
    });
    await recordAuditEvent({
      actorId: userId,
      action: "account.profile_updated",
      targetType: "user",
      targetId: userId,
      metadata: { fields: Object.keys(input) },
    });
    emitProfileUpdated({
      userId,
      displayName: user.displayName ?? undefined,
      avatarUrl: user.avatarUrl,
      username: user.username,
    });
    return toProfileDTO(user);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new ConflictError("Email or username is already in use");
    }
    throw error;
  }
}

export async function changePassword(
  userId: string,
  input: ChangePasswordInput,
): Promise<void> {
  const user = await requireActiveUser(userId);
  if (!(await verifyPassword(user.passwordHash, input.currentPassword))) {
    throw new UnauthorizedError("Current password is incorrect");
  }
  const passwordHash = await hashPassword(input.newPassword);
  const now = new Date();
  await prisma.$transaction([
    prisma.user.update({ where: { id: userId }, data: { passwordHash } }),
    prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: now },
    }),
    prisma.userSession.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: now },
    }),
  ]);
  await recordAuditEvent({
    actorId: userId,
    action: "security.password_changed",
    targetType: "user",
    targetId: userId,
  });
}

async function verifyDestructiveAction(userId: string, password: string) {
  const user = await requireActiveUser(userId);
  if (!(await verifyPassword(user.passwordHash, password))) {
    throw new UnauthorizedError("Password is incorrect");
  }
  const ownedWorkspace = await prisma.workspace.findFirst({
    where: { ownerId: userId, deletedAt: null },
    select: { id: true },
  });
  if (ownedWorkspace) {
    throw new ForbiddenError(
      "Transfer or delete owned workspaces before changing account status",
    );
  }
  return user;
}

export async function disableAccount(userId: string, password: string): Promise<void> {
  await verifyDestructiveAction(userId, password);
  const now = new Date();
  await recordAuditEvent({
    actorId: userId,
    action: "account.disabled",
    targetType: "user",
    targetId: userId,
  });
  await prisma.$transaction([
    prisma.user.update({
      where: { id: userId },
      data: { disabledAt: now, accountState: "disabled" },
    }),
    prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: now },
    }),
    prisma.userSession.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: now },
    }),
  ]);
}

export async function deleteAccount(userId: string, password: string): Promise<void> {
  await verifyDestructiveAction(userId, password);
  const now = new Date();
  await recordAuditEvent({
    actorId: userId,
    action: "account.deleted",
    targetType: "user",
    targetId: userId,
  });
  await prisma.$transaction([
    prisma.user.update({
      where: { id: userId },
      data: { disabledAt: now, deletedAt: now, accountState: "deleted" },
    }),
    prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: now },
    }),
    prisma.userSession.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: now },
    }),
  ]);
}
