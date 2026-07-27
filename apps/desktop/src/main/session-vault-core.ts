import type { UserDTO } from "@orrbit/shared";

const MAX_SECRET_LENGTH = 16_384;

export interface StoredSession {
  version: 2;
  instanceId: string;
  refreshToken: string;
  sessionId: string;
  user: UserDTO;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  sessionId: string;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function requiredString(value: unknown, field: string, max = MAX_SECRET_LENGTH): string {
  if (typeof value !== "string" || !value || value.length > max) {
    throw new Error(`Invalid ${field}`);
  }
  return value;
}

export function parseUser(value: unknown): UserDTO {
  if (!isRecord(value)) throw new Error("Invalid user");
  requiredString(value.id, "user id", 200);
  return value as unknown as UserDTO;
}

export function parseTokens(value: unknown): AuthTokens {
  if (!isRecord(value)) throw new Error("Invalid authentication response");
  return {
    accessToken: requiredString(value.accessToken, "access token"),
    refreshToken: requiredString(value.refreshToken, "refresh token"),
    sessionId: requiredString(value.sessionId, "session id", 200),
  };
}

export function parseStored(value: unknown): StoredSession | null {
  if (!isRecord(value) || value.version !== 2) return null;
  try {
    return {
      version: 2,
      instanceId: requiredString(value.instanceId, "instance id", 200),
      refreshToken: requiredString(value.refreshToken, "refresh token"),
      sessionId: requiredString(value.sessionId, "session id", 200),
      user: parseUser(value.user),
    };
  } catch {
    return null;
  }
}
