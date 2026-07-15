import {
  RESERVED_USERNAMES,
  USERNAME_MAX_LENGTH,
  USERNAME_MIN_LENGTH,
  USERNAME_PATTERN,
} from "../constants/usernames.js";

export type UsernameValidationReason =
  | "INVALID_USERNAME"
  | "USERNAME_TOO_SHORT"
  | "USERNAME_TOO_LONG"
  | "USERNAME_RESERVED";

export interface UsernameValidationResult {
  valid: boolean;
  reason?: UsernameValidationReason;
  /** Exact valid lowercase username (never transformed from the input). */
  canonicalUsername?: string;
  /** @deprecated Use canonicalUsername. Kept for existing call sites. */
  normalizedUsername?: string;
}

/**
 * Validates a username without mutating it. Rejects surrounding whitespace,
 * uppercase letters, and any character outside the allowed lowercase set.
 */
export function validateUsernameFormat(raw: string): UsernameValidationResult {
  const trimmed = raw.trim();
  if (trimmed !== raw) {
    return { valid: false, reason: "INVALID_USERNAME" };
  }

  if (trimmed.length < USERNAME_MIN_LENGTH) {
    return { valid: false, reason: "USERNAME_TOO_SHORT" };
  }
  if (trimmed.length > USERNAME_MAX_LENGTH) {
    return { valid: false, reason: "USERNAME_TOO_LONG" };
  }
  if (!USERNAME_PATTERN.test(trimmed)) {
    return { valid: false, reason: "INVALID_USERNAME" };
  }
  if (RESERVED_USERNAMES.has(trimmed)) {
    return { valid: false, reason: "USERNAME_RESERVED" };
  }

  return {
    valid: true,
    canonicalUsername: trimmed,
    normalizedUsername: trimmed,
  };
}

/** Lowercase lookup helper for login identifiers only — not for storing usernames. */
export function normalizeUsernameForLookup(raw: string): string {
  return raw.trim().toLowerCase();
}
