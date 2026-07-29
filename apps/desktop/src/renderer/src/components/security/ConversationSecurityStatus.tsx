import React from "react";
import {
  SECURITY_LABELS,
  conversationSecurityStatus,
  type ConversationSecurityMode,
} from "@orrbit/shared";

export function ConversationSecurityStatus({
  mode,
  compact = false,
}: {
  mode: ConversationSecurityMode | string;
  compact?: boolean;
}) {
  let status;
  try {
    status = conversationSecurityStatus(mode as ConversationSecurityMode);
  } catch {
    return (
      <span
        className="text-[10px] text-danger"
        title="This client does not understand the conversation security mode. Sending is blocked."
      >
        Unknown security mode
      </span>
    );
  }
  return (
    <details className="app-no-drag relative text-[10px] text-content-faint">
      <summary
        className="cursor-pointer list-none rounded px-1.5 py-0.5 hover:bg-bg-hover"
        aria-label={`${status.label}. Show security explanation`}
      >
        {compact && mode === "SERVER_ENCRYPTED"
          ? "Server-readable"
          : status.label}
      </summary>
      <div className="absolute right-0 z-40 mt-1 w-72 rounded-md border border-border bg-bg-raised p-3 text-left shadow-lg">
        <p className="font-medium text-content">{status.label}</p>
        <p className="mt-1 leading-4 text-content-muted">{status.detail}</p>
        {mode === "SERVER_ENCRYPTED" && (
          <p className="mt-2 leading-4 text-content-muted">
            {SECURITY_LABELS.TRANSPORT}.{" "}
            {SECURITY_LABELS.E2EE_UNAVAILABLE}.
          </p>
        )}
      </div>
    </details>
  );
}
