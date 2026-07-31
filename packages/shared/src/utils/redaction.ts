const SENSITIVE_KEY =
  /^(authorization|cookie|set-cookie|password|passwordconfirm|passphrase|secret|token|accesstoken|refreshtoken|challengetoken|installationsessiontoken|api[-_]?key|private[-_]?key|protocol[-_]?state|key[-_]?package|recovery[-_]?secret|verification[-_]?code|ciphertext|envelope)$/i;
const URL_SECRET = /([?&](?:token|code|secret|key|signature)=)[^&#\s]+/gi;
const INVITE_PATH_SECRET = /(\/(?:api\/)?invites?\/)[A-Za-z0-9_-]{8,128}(?=\/|[?#\s]|$)/gi;
const BEARER = /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi;
const JWT = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g;
const ASSIGNMENT =
  /\b(password|secret|refreshToken|accessToken|authorization|cookie|api[-_]?key|private[-_]?key|protocol[-_]?state|key[-_]?package|recovery[-_]?secret|verification[-_]?code)\b(\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s,;]+)/gi;

export function redactText(value: string): string {
  return value
    .replace(INVITE_PATH_SECRET, "$1[REDACTED]")
    .replace(URL_SECRET, "$1[REDACTED]")
    .replace(BEARER, "Bearer [REDACTED]")
    .replace(JWT, "[REDACTED]")
    .replace(ASSIGNMENT, "$1$2[REDACTED]");
}

export function redactSensitive(value: unknown, depth = 0, seen = new WeakSet<object>()): unknown {
  if (typeof value === "string") return redactText(value);
  if (value === null || typeof value !== "object") return value;
  if (depth >= 8 || seen.has(value)) return "[REDACTED]";
  seen.add(value);
  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactText(value.message),
      stack: redactText(value.stack ?? ""),
    };
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactSensitive(item, depth + 1, seen));
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      SENSITIVE_KEY.test(key) ? "[REDACTED]" : redactSensitive(item, depth + 1, seen),
    ]),
  );
}
