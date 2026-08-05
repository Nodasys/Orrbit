import { ApiError } from "./api.js";
import i18n from "./i18n.js";

export type UserFacingErrorCategory =
  | "offline"
  | "reconnecting"
  | "authentication"
  | "permission"
  | "not_found"
  | "expired"
  | "conflict"
  | "validation"
  | "rate_limited"
  | "server_unavailable"
  | "timeout"
  | "update"
  | "media"
  | "unknown";

export type UserFacingErrorContext =
  | "generic"
  | "message"
  | "conversation"
  | "profile"
  | "workspace"
  | "invitation"
  | "settings"
  | "voice"
  | "upload"
  | "update"
  | "connection";

export interface UserFacingError {
  category: UserFacingErrorCategory;
  /** Already-translated message safe for ordinary UI. */
  message: string;
  retryable: boolean;
  recoveryAction?: "retry" | "sign_in" | "go_home" | "dismiss";
  /** Stable technical code for diagnostics only — never render in normal UI. */
  technicalCode?: string;
  correlationId?: string;
  /** Sanitized short reference for support. */
  supportReference?: string;
}

function isNetworkLike(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const message = error.message.toLowerCase();
  return (
    error.name === "TypeError" ||
    error.name === "AbortError" ||
    message.includes("failed to fetch") ||
    message.includes("networkerror") ||
    message.includes("network request failed") ||
    message.includes("load failed") ||
    message.includes("fetch failed")
  );
}

function categoryFromStatus(status: number): UserFacingErrorCategory {
  if (status === 401) return "authentication";
  if (status === 403) return "permission";
  if (status === 404) return "not_found";
  if (status === 409) return "conflict";
  if (status === 410) return "expired";
  if (status === 422 || status === 400) return "validation";
  if (status === 429) return "rate_limited";
  if (status >= 500) return "server_unavailable";
  if (status === 0) return "offline";
  return "unknown";
}

function messageKeyFor(category: UserFacingErrorCategory, context: UserFacingErrorContext): string {
  const contextual: Partial<Record<UserFacingErrorContext, string>> = {
    message: "errors.context.message",
    conversation: "errors.context.conversation",
    profile: "errors.context.profile",
    workspace: "errors.context.workspace",
    invitation: "errors.context.invitation",
    settings: "errors.context.settings",
    voice: "errors.context.voice",
    upload: "errors.context.upload",
    update: "errors.context.update",
    connection: "errors.context.connection",
  };

  if (category === "offline") return "errors.offline";
  if (category === "reconnecting") return "errors.reconnecting";
  if (category === "authentication") return "errors.sessionExpired";
  if (category === "permission") return "errors.permission";
  if (category === "expired") {
    return context === "invitation" ? "errors.invitationExpired" : "errors.expired";
  }
  if (category === "not_found") {
    if (context === "conversation") return "errors.conversationGone";
    if (context === "workspace") return "errors.workspaceGone";
    if (context === "invitation") return "errors.invitationGone";
    return "errors.notFound";
  }
  if (category === "conflict") return "errors.conflict";
  if (category === "validation") return "errors.validation";
  if (category === "rate_limited") return "errors.rateLimited";
  if (category === "server_unavailable") return "errors.serverUnavailable";
  if (category === "timeout") return "errors.timeout";
  if (category === "update") return "errors.update";
  if (category === "media") return "errors.media";

  return contextual[context] ?? "errors.generic";
}

function supportReference(code?: string): string | undefined {
  if (!code) return undefined;
  const compact =
    code
      .replace(/[^A-Za-z0-9]/g, "")
      .slice(0, 8)
      .toUpperCase() || "UNKNOWN";
  return `ORR-${compact}`;
}

function translate(key: string, options?: Record<string, unknown>): string {
  return i18n.t(key, { defaultValue: i18n.t("errors.generic"), ...options });
}

/**
 * Normalize any thrown value into a stable, user-safe error presentation.
 * Technical details stay on the object for diagnostics — never render them directly.
 */
export function normalizeError(
  error: unknown,
  context: UserFacingErrorContext = "generic",
): UserFacingError {
  if (error instanceof ApiError) {
    const category = categoryFromStatus(error.status);
    const retryAfter =
      error.details &&
      typeof error.details === "object" &&
      "retryAfterSeconds" in error.details &&
      typeof (error.details as { retryAfterSeconds?: unknown }).retryAfterSeconds === "number"
        ? (error.details as { retryAfterSeconds: number }).retryAfterSeconds
        : undefined;

    const message =
      category === "rate_limited" && retryAfter
        ? translate("errors.rateLimitedWait", { seconds: retryAfter })
        : translate(messageKeyFor(category, context));

    return {
      category,
      message,
      retryable:
        category === "server_unavailable" || category === "timeout" || category === "offline",
      recoveryAction:
        category === "authentication"
          ? "sign_in"
          : category === "not_found" && context === "workspace"
            ? "go_home"
            : category === "server_unavailable" || category === "offline" || category === "timeout"
              ? "retry"
              : "dismiss",
      technicalCode: error.code || String(error.status),
      supportReference: supportReference(error.code || String(error.status)),
    };
  }

  if (isNetworkLike(error)) {
    return {
      category: "offline",
      message: translate("errors.offline"),
      retryable: true,
      recoveryAction: "retry",
      technicalCode: "NETWORK",
      supportReference: "ORR-NETWORK",
    };
  }

  if (error instanceof Error) {
    const lower = error.message.toLowerCase();
    if (lower.includes("timeout") || lower.includes("timed out")) {
      return {
        category: "timeout",
        message: translate(messageKeyFor("timeout", context)),
        retryable: true,
        recoveryAction: "retry",
        technicalCode: "TIMEOUT",
        supportReference: "ORR-TIMEOUT",
      };
    }
  }

  return {
    category: "unknown",
    message: translate(messageKeyFor("unknown", context)),
    retryable: false,
    recoveryAction: "dismiss",
    technicalCode: "UNKNOWN",
    supportReference: "ORR-UNKNOWN",
  };
}

/** Convenience: return only the user-facing message. Never returns raw HTTP/JS text. */
export function getUserFacingErrorMessage(
  error: unknown,
  context: UserFacingErrorContext = "generic",
): string {
  return normalizeError(error, context).message;
}

/** True when a string looks like a raw technical error that must not be shown. */
export function looksLikeTechnicalErrorText(value: string): boolean {
  const text = value.trim();
  if (!text) return false;
  return (
    /\b(404|401|403|500|502|503)\b/.test(text) ||
    /failed to fetch/i.test(text) ||
    /networkerror/i.test(text) ||
    /request failed/i.test(text) ||
    /statusText/i.test(text) ||
    /ECONNREFUSED|ENOTFOUND|ETIMEDOUT/i.test(text) ||
    /TypeError:/i.test(text) ||
    /at\s+\S+\s+\(/.test(text)
  );
}
