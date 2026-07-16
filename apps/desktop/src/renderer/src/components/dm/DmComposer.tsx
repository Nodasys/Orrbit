import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { DM_LIMITS } from "@orrbit/shared";
import { useDmStore } from "../../store/dm.js";
import { canSendMessages } from "../../lib/connection-send-policy.js";
import { useConnectionStore } from "../../store/connection.js";
import { composerSendButtonClass, composerShellClass } from "../../lib/fieldStyles.js";
import { cn } from "../../lib/cn.js";
import { Icon } from "../ui/Icons.js";

export function DmComposer({ conversationId }: { conversationId: string }) {
  const { t } = useTranslation();
  const sendMessage = useDmStore((s) => s.sendMessage);
  const setDraft = useDmStore((s) => s.setDraft);
  const typingStart = useDmStore((s) => s.typingStart);
  const typingStop = useDmStore((s) => s.typingStop);
  const draft = useDmStore((s) => s.draftsByConversation[conversationId]);
  const replyTarget = useDmStore((s) => s.replyTargetByConversation[conversationId] ?? null);
  const setReplyTarget = useDmStore((s) => s.setReplyTarget);
  const canSendDetail = useDmStore((s) => s.activeDetail?.canSend !== false);
  const sendBlockedReason = useDmStore((s) => s.activeDetail?.sendBlockedReason);
  const connectionPhase = useConnectionStore((s) => s.phase);
  const apiReachable = useConnectionStore((s) => s.apiReachable);
  const canSend = canSendMessages(connectionPhase, apiReachable) && canSendDetail;
  const [value, setValue] = useState(draft?.content ?? "");
  const typingRef = useRef(false);
  const stopTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    setValue(draft?.content ?? "");
  }, [conversationId, draft?.content]);

  useEffect(() => {
    return () => stopTyping();
  }, [conversationId]);

  const startTyping = () => {
    if (!typingRef.current) {
      typingRef.current = true;
      typingStart(conversationId);
    }
    if (stopTimer.current) clearTimeout(stopTimer.current);
    stopTimer.current = setTimeout(stopTyping, 2500);
  };

  const stopTyping = () => {
    if (typingRef.current) {
      typingRef.current = false;
      typingStop(conversationId);
    }
    if (stopTimer.current) {
      clearTimeout(stopTimer.current);
      stopTimer.current = null;
    }
  };

  const submit = () => {
    const trimmed = value.trim();
    if (!trimmed || !canSend) return;
    sendMessage(conversationId, {
      content: trimmed.slice(0, DM_LIMITS.MESSAGE_MAX_LENGTH),
      replyToMessageId: replyTarget?.id ?? draft?.replyToMessageId ?? null,
    });
    setValue("");
    stopTyping();
    textareaRef.current?.focus();
  };

  return (
    <div className="px-3 pb-3 pt-2">
      {replyTarget && (
        <div className="mb-2 flex items-start justify-between gap-2 rounded-md border border-border bg-bg-panel px-3 py-2">
          <div className="min-w-0">
            <p className="text-[11px] text-content-faint">
              {t("dm.replyingTo", {
                author:
                  replyTarget.sender?.nickname ||
                  replyTarget.sender?.displayName ||
                  replyTarget.sender?.username ||
                  t("dm.unknownUser"),
              })}
            </p>
            <p className="truncate text-sm text-content-muted">{replyTarget.content}</p>
          </div>
          <button
            type="button"
            onClick={() => setReplyTarget(conversationId, null)}
            className="shrink-0 rounded-md p-1 text-content-faint hover:bg-bg-hover hover:text-content"
          >
            <Icon name="close" size={14} />
          </button>
        </div>
      )}
      {!canSendDetail && sendBlockedReason && (
        <p className="mb-2 text-[11px] text-content-faint">{sendBlockedReason}</p>
      )}
      <div className={cn(composerShellClass, !canSend && "opacity-70")}>
        <textarea
          ref={textareaRef}
          rows={1}
          value={value}
          disabled={!canSend}
          placeholder={t("dm.composerPlaceholder")}
          onChange={(event) => {
            const next = event.target.value.slice(0, DM_LIMITS.MESSAGE_MAX_LENGTH);
            setValue(next);
            setDraft(conversationId, next, replyTarget?.id ?? null);
            if (next.trim()) startTyping();
            else stopTyping();
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              submit();
            }
          }}
          className="min-h-[1.375rem] max-h-32 w-full flex-1 resize-none border-0 bg-transparent py-2 text-sm leading-5 text-content outline-none placeholder:text-content-faint"
        />
        <button
          type="button"
          disabled={!canSend || !value.trim()}
          onClick={submit}
          className={composerSendButtonClass}
          aria-label={t("common.send")}
        >
          <Icon name="send" size={14} />
        </button>
      </div>
    </div>
  );
}
