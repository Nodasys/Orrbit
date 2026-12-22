import { normalizeInstanceUrl } from "@orrbit/shared";

export type AuthDeepLinkAction =
  | "verify-email"
  | "confirm-email-change"
  | "reset-password"
  | "invitation";

export type DeepLinkCommand =
  | { type: "open" }
  | { type: "open-workspace"; workspaceId: string }
  | { type: "open-channel"; workspaceId: string; channelId: string }
  | {
      type: "open-message";
      workspaceId: string;
      channelId: string;
      messageId: string;
    }
  | { type: "open-conversation"; conversationId: string }
  | { type: "open-dm"; conversationId: string; messageId?: string }
  | { type: "open-user"; userId: string }
  | { type: "join-invite"; inviteCode: string; instanceBaseUrl?: string }
  | { type: "open-settings"; section?: "notifications" | "ideas" | "reports" }
  | { type: "open-unread" };

export type DeepLinkPayload =
  | { action: AuthDeepLinkAction; token: string; instanceBaseUrl?: string }
  | DeepLinkCommand;

const AUTH_ACTIONS = new Set<AuthDeepLinkAction>([
  "verify-email",
  "confirm-email-change",
  "reset-password",
  "invitation",
]);
const TOKEN = /^[A-Za-z0-9_-]{16,512}$/;
const INVITE = /^[A-Za-z0-9_-]{8,128}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function normalizeInviteInstance(value: string | null): string | null {
  if (!value || value.length > 2_048) return null;
  const normalized = normalizeInstanceUrl(value);
  if (!normalized) return null;
  const url = new URL(value);
  return url.pathname === "/" && normalized.baseUrl === url.origin ? normalized.baseUrl : null;
}

function noUnexpectedUrlParts(url: URL, allowedParams: readonly string[]): boolean {
  if (url.username || url.password || url.hash) return false;
  return [...url.searchParams.keys()].every(
    (key) => allowedParams.includes(key) && url.searchParams.getAll(key).length === 1,
  );
}

export function parseOrrbitDeepLink(value: string): DeepLinkPayload | null {
  try {
    const url = new URL(value);
    if (url.protocol !== "orrbit:") return null;
    const host = url.hostname.toLowerCase();
    const segments = url.pathname.split("/").filter(Boolean);

    if (AUTH_ACTIONS.has(host as AuthDeepLinkAction)) {
      if (segments.length || !noUnexpectedUrlParts(url, ["token"])) return null;
      const token = url.searchParams.get("token") ?? "";
      return TOKEN.test(token) ? { action: host as AuthDeepLinkAction, token } : null;
    }

    if (host === "invite" && segments.length === 1 && INVITE.test(segments[0]!)) {
      if (!noUnexpectedUrlParts(url, ["instance"])) return null;
      const rawInstance = url.searchParams.get("instance");
      const instanceBaseUrl = rawInstance ? normalizeInviteInstance(rawInstance) : null;
      if (rawInstance && !instanceBaseUrl) return null;
      return {
        type: "join-invite",
        inviteCode: segments[0]!,
        ...(instanceBaseUrl ? { instanceBaseUrl } : {}),
      };
    }

    if (!noUnexpectedUrlParts(url, [])) return null;
    if (host === "open" && segments.length === 0) return { type: "open" };
    if (host === "unread" && segments.length === 0) return { type: "open-unread" };
    if (host === "settings") {
      if (segments.length === 0) return { type: "open-settings" };
      const section = segments[0];
      if (
        segments.length === 1 &&
        (section === "notifications" || section === "ideas" || section === "reports")
      ) {
        return { type: "open-settings", section };
      }
      return null;
    }
    if (host === "conversation" && segments.length === 1 && UUID.test(segments[0]!)) {
      return { type: "open-conversation", conversationId: segments[0]! };
    }
    if (host === "user" && segments.length === 1 && UUID.test(segments[0]!)) {
      return { type: "open-user", userId: segments[0]! };
    }
    if (host !== "workspace" || !UUID.test(segments[0] ?? "")) return null;
    const workspaceId = segments[0]!;
    if (segments.length === 1) return { type: "open-workspace", workspaceId };
    if (segments.length >= 3 && segments[1] === "channel" && UUID.test(segments[2]!)) {
      const channelId = segments[2]!;
      if (segments.length === 3) {
        return { type: "open-channel", workspaceId, channelId };
      }
      if (segments.length === 5 && segments[3] === "message" && UUID.test(segments[4]!)) {
        return {
          type: "open-message",
          workspaceId,
          channelId,
          messageId: segments[4]!,
        };
      }
    }
    return null;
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

export function isAuthDeepLink(
  payload: DeepLinkPayload,
): payload is Extract<DeepLinkPayload, { action: AuthDeepLinkAction }> {
  return "action" in payload;
}

export function validateDeepLinkCommand(value: unknown): asserts value is DeepLinkCommand {
  const item = value as Record<string, unknown> | null;
  if (!item || typeof item.type !== "string") throw new Error("Invalid deep-link command");
  const keys = Object.keys(item).sort().join(",");
  switch (item.type) {
    case "open":
    case "open-unread":
      if (keys !== "type") throw new Error("Invalid deep-link command");
      return;
    case "open-workspace":
      if (keys !== "type,workspaceId" || !UUID.test(String(item.workspaceId))) break;
      return;
    case "open-channel":
      if (
        keys !== "channelId,type,workspaceId" ||
        !UUID.test(String(item.workspaceId)) ||
        !UUID.test(String(item.channelId))
      )
        break;
      return;
    case "open-message":
      if (
        keys !== "channelId,messageId,type,workspaceId" ||
        !UUID.test(String(item.workspaceId)) ||
        !UUID.test(String(item.channelId)) ||
        !UUID.test(String(item.messageId))
      )
        break;
      return;
    case "open-conversation":
      if (keys !== "conversationId,type" || !UUID.test(String(item.conversationId))) break;
      return;
    case "open-dm":
      if (
        !["conversationId,type", "conversationId,messageId,type"].includes(keys) ||
        !UUID.test(String(item.conversationId)) ||
        (item.messageId !== undefined && !UUID.test(String(item.messageId)))
      )
        break;
      return;
    case "open-user":
      if (keys !== "type,userId" || !UUID.test(String(item.userId))) break;
      return;
    case "join-invite":
      if (
        !["inviteCode,type", "instanceBaseUrl,inviteCode,type"].includes(keys) ||
        !INVITE.test(String(item.inviteCode)) ||
        (item.instanceBaseUrl !== undefined &&
          normalizeInviteInstance(String(item.instanceBaseUrl)) !== item.instanceBaseUrl)
      )
        break;
      return;
    case "open-settings":
      if (
        !["type", "section,type"].includes(keys) ||
        (item.section !== undefined &&
          item.section !== "notifications" &&
          item.section !== "ideas" &&
          item.section !== "reports")
      )
        break;
      return;
  }
  throw new Error("Invalid deep-link command");
}
