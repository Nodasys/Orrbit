export type DeepLinkAction =
  | "verify-email"
  | "confirm-email-change"
  | "reset-password"
  | "invitation";

export interface DeepLinkPayload {
  action: DeepLinkAction;
  token: string;
}

const ACTIONS = new Set<DeepLinkAction>([
  "verify-email",
  "confirm-email-change",
  "reset-password",
  "invitation",
]);
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,512}$/;

export function parseOrrbitDeepLink(value: string): DeepLinkPayload | null {
  try {
    const url = new URL(value);
    if (url.protocol !== "orrbit:") return null;
    const action = (url.hostname || url.pathname.replace(/^\/+/, "")) as DeepLinkAction;
    if (!ACTIONS.has(action)) return null;
    const token = url.searchParams.get("token") ?? "";
    if (!TOKEN_PATTERN.test(token)) return null;
    return { action, token };
  } catch {
    return null;
  }
}

export function findDeepLink(argv: readonly string[]): DeepLinkPayload | null {
  for (const argument of argv) {
    const parsed = parseOrrbitDeepLink(argument);
    if (parsed) return parsed;
  }
  return null;
}
