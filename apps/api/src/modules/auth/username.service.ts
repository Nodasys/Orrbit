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
  const trimmed = base.slice(0, USERNAME_MAX_LENGTH - 3);
  const candidates: string[] = [];
  for (let i = 1; i <= 20; i += 1) {
    candidates.push(`${trimmed}${i}`.slice(0, USERNAME_MAX_LENGTH));
    candidates.push(`${trimmed}_${i}`.slice(0, USERNAME_MAX_LENGTH));
  }
  return candidates;
}

async function isUsernameTaken(canonicalUsername: string): Promise<boolean> {
  const existing = await prisma.user.findFirst({
    where: {
      OR: [{ username: canonicalUsername }, { usernameNormalized: canonicalUsername }],
    },
    select: { id: true },
  });
  return Boolean(existing);
}

async function buildSuggestions(canonicalBase: string): Promise<string[]> {
  const suggestions: string[] = [];
  for (const candidate of suggestionCandidates(canonicalBase)) {
    if (suggestions.length >= 5) break;
    const validation = validateUsernameFormat(candidate);
    if (!validation.valid || !validation.canonicalUsername) continue;
    if (await isUsernameTaken(validation.canonicalUsername)) continue;
    suggestions.push(candidate);
  }
  return suggestions;
}

export async function checkUsernameAvailability(
  rawUsername: string,
): Promise<UsernameCheckResult> {
  const validation = validateUsernameFormat(rawUsername);
  const canonicalUsername = validation.canonicalUsername ?? rawUsername;

  if (!validation.valid) {
    const reason = validation.reason === "INVALID_USERNAME" ? "INVALID_USERNAME" : validation.reason;
    const suggestions = await buildSuggestions(
      canonicalUsername.replace(/[^a-z0-9_]/g, "").slice(0, USERNAME_MAX_LENGTH) || "user",
    );
    return {
      valid: false,
      available: false,
      username: rawUsername,
      normalizedUsername: canonicalUsername,
      reason: reason ?? "INVALID_USERNAME",
      suggestions: suggestions.length > 0 ? suggestions : undefined,
    };
  }

  const taken = await isUsernameTaken(canonicalUsername);
  if (taken) {
    const suggestions = await buildSuggestions(canonicalUsername);
    return {
      valid: true,
      available: false,
      username: rawUsername,
      normalizedUsername: canonicalUsername,
      reason: "USERNAME_ALREADY_USED",
      suggestions: suggestions.length > 0 ? suggestions : undefined,
    };
  }

  return {
    valid: true,
    available: true,
    username: rawUsername,
    normalizedUsername: canonicalUsername,
    reason: null,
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
  if (!validation.valid || !validation.canonicalUsername) {
    throw new BadRequestError("Invalid username", { reason: validation.reason });
  }

  if (validation.canonicalUsername === user.usernameNormalized) {
    return toUserDTO(user);
  }

  const taken = await isUsernameTaken(validation.canonicalUsername);
  if (taken) {
    throw new ConflictError("This username is already in use.", {
      field: "username",
      code: "USERNAME_ALREADY_USED",
    });
  }

  const now = new Date();
  const updated = await prisma.user.update({
    where: { id: userId },
    data: {
      username: validation.canonicalUsername,
      usernameNormalized: validation.canonicalUsername,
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
