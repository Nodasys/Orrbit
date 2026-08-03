import type { MessageReplyPreviewDTO } from "@orrbit/shared";
import { useTranslation } from "react-i18next";
import { cn } from "../../lib/cn.js";

interface InlineReplyQuoteProps {
  replyTo: MessageReplyPreviewDTO;
  onJump?: () => void;
  className?: string;
}

export function InlineReplyQuote({ replyTo, onJump, className }: InlineReplyQuoteProps) {
  const { t } = useTranslation();
  const label = replyTo.deleted
    ? t("message.originalUnavailable")
    : replyTo.type === "gif"
      ? (replyTo.content ?? "GIF")
      : (replyTo.content ?? "");

  return (
    <button
      type="button"
      onClick={onJump}
      className={cn(
        "mb-1 flex w-full max-w-xl items-start gap-2 rounded-md border-l-2 border-brand/60 bg-bg-raised/70 px-2 py-1 text-left hover:bg-bg-hover",
        className,
      )}
    >
      <span className="text-[11px] text-content-faint">
        {t("message.replyingTo", { author: replyTo.author.displayName })}
      </span>
      <span className="truncate text-[11px] text-content-muted">{label}</span>
    </button>
  );
}
