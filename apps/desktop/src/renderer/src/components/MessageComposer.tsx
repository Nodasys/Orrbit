import { useEffect, useRef, useState } from "react";
import { LIMITS } from "@orrbit/shared";
import { useChatStore } from "../store/chat.js";
import { socketManager } from "../lib/socket.js";

export function MessageComposer({
  channelId,
  channelName,
}: {
  channelId: string;
  channelName: string;
}) {
  const sendMessage = useChatStore((s) => s.sendMessage);
  const [value, setValue] = useState("");
  const typingRef = useRef(false);
  const stopTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Reset the composer when switching channels.
  useEffect(() => {
    setValue("");
    stopTyping();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channelId]);

  const startTyping = () => {
    if (!typingRef.current) {
      typingRef.current = true;
      socketManager.typingStart(channelId);
    }
    if (stopTimer.current) clearTimeout(stopTimer.current);
    stopTimer.current = setTimeout(stopTyping, 2500);
  };

  const stopTyping = () => {
    if (typingRef.current) {
      typingRef.current = false;
      socketManager.typingStop(channelId);
    }
    if (stopTimer.current) {
      clearTimeout(stopTimer.current);
      stopTimer.current = null;
    }
  };

  const submit = () => {
    const trimmed = value.trim();
    if (!trimmed) return;
    sendMessage(channelId, trimmed.slice(0, LIMITS.MESSAGE_MAX_LENGTH));
    setValue("");
    stopTyping();
    textareaRef.current?.focus();
  };

  return (
    <div className="px-4 pb-4 pt-1">
      <div className="flex items-end gap-2 rounded-lg border border-border bg-bg-raised px-3 py-2 focus-within:border-brand">
        <textarea
          ref={textareaRef}
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            if (e.target.value) startTyping();
            else stopTyping();
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
          rows={1}
          placeholder={`Message #${channelName}`}
          className="max-h-40 flex-1 resize-none bg-transparent text-sm text-content placeholder:text-content-faint focus:outline-none"
        />
        <button
          onClick={submit}
          disabled={!value.trim()}
          className="rounded-md bg-brand px-3 py-1.5 text-sm font-medium text-white transition-colors hover:bg-brand-hover disabled:opacity-40"
        >
          Send
        </button>
      </div>
    </div>
  );
}
