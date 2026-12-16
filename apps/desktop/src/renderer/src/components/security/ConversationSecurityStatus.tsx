import {
  type ConversationSecurityMode,
  conversationSecurityStatus,
  SECURITY_LABELS,
} from "@orrbit/shared";
import { Icon } from "../ui/Icons.js";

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
    <details className="app-no-drag relative text-[11px] text-content-faint">
      <summary
        className="inline-flex cursor-pointer list-none items-center gap-1 rounded-full border border-border-subtle px-2 py-0.5 transition-colors hover:border-border hover:text-content-muted"
        aria-label={`${status.label}. Show security explanation`}
      >
        <Icon name="lock" size={11} />
        {compact && mode === "SERVER_ENCRYPTED" ? "Server-readable" : status.label}
      </summary>
      <div className="absolute right-0 z-40 mt-1.5 w-72 animate-pop-in rounded-xl border border-border bg-bg-panel p-3 text-left shadow-theme">
        <p className="font-medium text-content">{status.label}</p>
        <p className="mt-1 leading-4 text-content-muted">{status.detail}</p>
        {mode === "SERVER_ENCRYPTED" && (
          <p className="mt-2 leading-4 text-content-muted">
            {SECURITY_LABELS.TRANSPORT}. {SECURITY_LABELS.E2EE_UNAVAILABLE}.
          </p>
        )}
      </div>
    </details>
  );
}
