import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { LIMITS, type ConversationMessageType } from "@orrbit/shared";
import { cn } from "../../lib/cn.js";
import { Icon } from "../ui/Icons.js";
import { Spinner } from "../ui/Spinner.js";

export function Composer({
  sending,
  disabled,
  onSend,
  onTypingStart,
  onTypingStop,
}: {
  sending: boolean;
  disabled?: boolean;
  onSend: (type: ConversationMessageType, content: string) => Promise<boolean>;
  onTypingStart: () => void;
  onTypingStop: () => void;
}) {
  const [mode, setMode] = useState<ConversationMessageType>("reply");
  const [content, setContent] = useState("");
  const [attempted, setAttempted] = useState(false);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const trimmed = content.trim();
  const tooLong = content.length > LIMITS.MESSAGE_MAX_LENGTH;
  const invalid = !trimmed || tooLong;

  useEffect(() => () => {
    if (typingTimer.current) clearTimeout(typingTimer.current);
    onTypingStop();
  }, [onTypingStop]);

  const submit = async () => {
    setAttempted(true);
    if (invalid || sending || disabled) return;
    onTypingStop();
    const sent = await onSend(mode, trimmed);
    if (sent) {
      setContent("");
      setAttempted(false);
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void submit();
    }
  };

  return (
    <div className={cn("rounded-lg border bg-bg-raised shadow-sm", mode === "private_note" ? "border-amber-500/45" : "border-border focus-within:border-brand")}>
      <div className="flex border-b border-border-subtle p-1">
        {(["reply", "private_note"] as const).map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => setMode(value)}
            aria-pressed={mode === value}
            className={cn(
              "rounded px-2.5 py-1 text-[10px] font-semibold",
              mode === value
                ? value === "private_note"
                  ? "bg-amber-500/15 text-amber-300"
                  : "bg-brand-muted text-brand"
                : "text-content-faint hover:bg-bg-hover hover:text-content",
            )}
          >
            {value === "reply" ? "Reply" : "Private note"}
          </button>
        ))}
      </div>
      <textarea
        value={content}
        disabled={disabled || sending}
        rows={3}
        maxLength={LIMITS.MESSAGE_MAX_LENGTH + 1}
        aria-label={mode === "reply" ? "Write a reply" : "Write a private note"}
        aria-invalid={attempted && invalid}
        placeholder={mode === "reply" ? "Reply to the conversation…" : "Add an internal note…"}
        onKeyDown={handleKeyDown}
        onChange={(event) => {
          setContent(event.target.value);
          onTypingStart();
          if (typingTimer.current) clearTimeout(typingTimer.current);
          typingTimer.current = setTimeout(onTypingStop, 1200);
        }}
        className="w-full resize-none bg-transparent px-3 py-2 text-xs leading-5 text-content outline-none placeholder:text-content-faint disabled:cursor-not-allowed"
      />
      <div className="flex min-h-9 items-center justify-between gap-2 border-t border-border-subtle px-2">
        <div className="flex items-center gap-1">
          <button type="button" disabled title="Attachments are not available yet" className="rounded p-1.5 text-content-faint disabled:cursor-not-allowed disabled:opacity-45">
            <span className="text-[11px] font-bold" aria-hidden="true">+</span>
            <span className="sr-only">Attach file (not available)</span>
          </button>
          <button type="button" disabled title="Voice messages are not available yet" className="rounded px-1.5 py-1 text-[10px] text-content-faint disabled:cursor-not-allowed disabled:opacity-45">
            Voice
          </button>
          <span className="text-[9px] text-content-faint">Type / for canned responses</span>
        </div>
        <div className="flex items-center gap-2">
          <span className={cn("text-[9px]", tooLong ? "text-red-300" : "text-content-faint")}>
            {content.length}/{LIMITS.MESSAGE_MAX_LENGTH}
          </span>
          <button
            type="button"
            onClick={() => void submit()}
            disabled={disabled || sending || invalid}
            className={cn(
              "flex h-7 items-center gap-1.5 rounded-md px-3 text-[11px] font-semibold text-white disabled:cursor-not-allowed disabled:opacity-45",
              mode === "private_note" ? "bg-amber-600" : "bg-brand",
            )}
          >
            {sending ? <Spinner className="h-3 w-3" /> : <Icon name="send" size={12} />}
            {sending ? "Sending" : mode === "reply" ? "Send reply" : "Add note"}
          </button>
        </div>
      </div>
      {attempted && !trimmed && <p className="px-3 pb-2 text-[10px] text-red-300">Enter a message before sending.</p>}
      {tooLong && <p className="px-3 pb-2 text-[10px] text-red-300">Message is too long.</p>}
    </div>
  );
}
