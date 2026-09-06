/** Publisher / viewer screen-share model (availability ≠ viewing). */

export type ScreenSharePublishPhase =
  | "idle"
  | "selecting_source"
  | "starting"
  | "publishing"
  | "stopping"
  | "failed";

export type ScreenShareSourceKind = "screen" | "window";

export type ScreenShareViewerQuality = "auto" | "low" | "medium" | "high";

export type ScreenShareErrorCategory =
  | "source_unavailable"
  | "permission_denied"
  | "capture_failed"
  | "publish_failed"
  | "cancelled"
  | "unknown";

export interface ScreenSharePublishState {
  phase: ScreenSharePublishPhase;
  sourceId: string | null;
  sourceKind: ScreenShareSourceKind | null;
  sourceName: string | null;
  audioRequested: boolean;
  audioAvailable: boolean;
  audioUnavailableNotice: string | null;
  error: string | null;
  errorCategory: ScreenShareErrorCategory | null;
}

export const idleScreenSharePublishState = (): ScreenSharePublishState => ({
  phase: "idle",
  sourceId: null,
  sourceKind: null,
  sourceName: null,
  audioRequested: false,
  audioAvailable: false,
  audioUnavailableNotice: null,
  error: null,
  errorCategory: null,
});

export function isScreenShareSource(source: string): boolean {
  return source === "screen_share" || source === "screen_share_audio";
}

export function screenShareUserMessage(
  category: ScreenShareErrorCategory,
  detail?: string,
): string {
  switch (category) {
    case "source_unavailable":
      return "The selected window is no longer available.";
    case "permission_denied":
      return "Screen sharing couldn't start.";
    case "capture_failed":
      return "Screen sharing couldn't start.";
    case "publish_failed":
      return "Screen sharing couldn't start.";
    case "cancelled":
      return "Screen sharing stopped.";
    default:
      return detail && !looksInternal(detail) ? detail : "Screen sharing couldn't start.";
  }
}

export function categorizeScreenShareError(error: unknown): {
  category: ScreenShareErrorCategory;
  message: string;
} {
  const raw = error instanceof Error ? error.message : String(error ?? "");
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || /denied|not allowed|permission/i.test(raw)) {
    return { category: "permission_denied", message: screenShareUserMessage("permission_denied") };
  }
  if (
    name === "NotFoundError" ||
    /no longer available|SOURCE_GONE|source.?gone|not found/i.test(raw)
  ) {
    return {
      category: "source_unavailable",
      message: screenShareUserMessage("source_unavailable"),
    };
  }
  if (/SOURCE_EXPIRED|expired|stale/i.test(raw)) {
    return {
      category: "source_unavailable",
      message: screenShareUserMessage("source_unavailable"),
    };
  }
  if (/cancel|abort/i.test(raw)) {
    return { category: "cancelled", message: screenShareUserMessage("cancelled") };
  }
  if (/publish|livekit|negotiation/i.test(raw)) {
    return { category: "publish_failed", message: screenShareUserMessage("publish_failed") };
  }
  return { category: "capture_failed", message: screenShareUserMessage("capture_failed", raw) };
}

function looksInternal(text: string): boolean {
  return /DOMException|getDisplayMedia|Track SID|LiveKit|IPC|HTTP\/|electron/i.test(text);
}
