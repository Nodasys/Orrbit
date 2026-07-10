import type { ChangeUsernameInput, UsernameCheckResult } from "@orrbit/shared";
import {
  USERNAME_CHANGE_COOLDOWN_MS,
  USERNAME_MAX_LENGTH,
  validateUsernameFormat,
} from "@orrbit/shared";
import { prisma } from "../../lib/prisma.js";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "../../lib/errors.js";
import { recordSecurityAudit } from "../../lib/security-audit.js";
import { toUserDTO } from "../../lib/mappers.js";
import type { UserDTO } from "@orrbit/shared";

function suggestionCandidates(base: string): string[] {
  const trimmed = base.slice(0, USERNAME_MAX_LENGTH - 4);
  const candidates: string[] = [];
  for (let i = 1; i <= 20; i += 1) {
    candidates.push(`${trimmed}_${String(i).padStart(2, "0")}`);
  }
  candidates.push(`${trimmed}.dev`, `${trimmed}_dev`, `${trimmed}.io`, `${trimmed}1`);
  return candidates;
}

async function isUsernameTaken(normalizedUsername: string): Promise<boolean> {
  const existing = await prisma.user.findUnique({
    where: { usernameNormalized: normalizedUsername },
    select: { id: true },
  });
  return Boolean(existing);
}

async function buildSuggestions(normalizedBase: string): Promise<string[]> {
  const suggestions: string[] = [];
  for (const candidate of suggestionCandidates(normalizedBase)) {
    if (suggestions.length >= 5) break;
    const validation = validateUsernameFormat(candidate);
    if (!validation.valid || !validation.normalizedUsername) continue;
    if (await isUsernameTaken(validation.normalizedUsername)) continue;
    suggestions.push(candidate);
  }
  return suggestions;
}

export async function checkUsernameAvailability(
  rawUsername: string,
): Promise<UsernameCheckResult> {
  const validation = validateUsernameFormat(rawUsername);
  const normalizedUsername = validation.normalizedUsername ?? rawUsername.trim().toLowerCase();

  if (!validation.valid) {
    const suggestions = await buildSuggestions(normalizedUsername.replace(/[^a-z0-9._-]/g, "") || "user");
    return {
      available: false,
      username: rawUsername.trim(),
      normalizedUsername,
      reason: validation.reason,
      suggestions: suggestions.length > 0 ? suggestions : undefined,
    };
  }

  const taken = await isUsernameTaken(normalizedUsername);
  if (taken) {
    const suggestions = await buildSuggestions(normalizedUsername);
    return {
      available: false,
      username: rawUsername.trim(),
      normalizedUsername,
      reason: "USERNAME_TAKEN",
      suggestions: suggestions.length > 0 ? suggestions : undefined,
    };
  }

  return {
    available: true,
    username: rawUsername.trim(),
    normalizedUsername,
  };
}

export async function changeUsername(
  userId: string,
  input: ChangeUsernameInput,
  audit?: { ipAddress?: string; userAgent?: string },
): Promise<UserDTO> {
  const user = await prisma.user.findFirst({
    where: { id: userId, deletedAt: null, disabledAt: null },
  });
  if (!user) throw new NotFoundError("User not found");

  if (
    user.usernameChangeAvailableAt &&
    user.usernameChangeAvailableAt.getTime() > Date.now()
  ) {
    throw new ForbiddenError(
      "Username can only be changed once every 30 days",
    );
  }

  const validation = validateUsernameFormat(input.username);
  if (!validation.valid || !validation.normalizedUsername) {
    throw new BadRequestError("Invalid username", { reason: validation.reason });
  }

  if (validation.normalizedUsername === user.usernameNormalized) {
    return toUserDTO(user);
  }

  const taken = await isUsernameTaken(validation.normalizedUsername);
  if (taken) {
    throw new ConflictError("Username is already taken");
  }

  const now = new Date();
  const updated = await prisma.user.update({
    where: { id: userId },
    data: {
      username: input.username,
      usernameNormalized: validation.normalizedUsername,
      usernameChangedAt: now,
      usernameChangeAvailableAt: new Date(now.getTime() + USERNAME_CHANGE_COOLDOWN_MS),
    },
  });

  await recordSecurityAudit({
    userId,
    action: "account.username_changed",
    ipAddress: audit?.ipAddress,
    userAgent: audit?.userAgent,
    metadata: {
      previousUsername: user.username,
      newUsername: updated.username,
    },
  });

  return toUserDTO(updated);
}
