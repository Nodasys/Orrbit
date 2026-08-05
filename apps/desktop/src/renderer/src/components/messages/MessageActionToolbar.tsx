import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { rectFromElement } from "../../lib/anchored-popover.js";
import { cn } from "../../lib/cn.js";
import {
  type ReactionConversationKind,
  useReactionPickerStore,
} from "../../store/reactionPicker.js";
import { Icon } from "../ui/Icons.js";

interface MessageActionToolbarProps {
  kind: ReactionConversationKind;
  conversationId: string;
  messageId: string;
  onReply?: () => void;
  onThread?: () => void;
  onMore?: (event: React.MouseEvent) => void;
  /** Keep visible while this message's picker is open. */
  forceVisible?: boolean;
  className?: string;
}

export function MessageActionToolbar({
  kind,
  conversationId,
  messageId,
  onReply,
  onThread,
  onMore,
  forceVisible = false,
  className,
}: MessageActionToolbarProps) {
  const { t } = useTranslation();
  const reactRef = useRef<HTMLButtonElement>(null);
  const openQuick = useReactionPickerStore((s) => s.openQuick);
  const target = useReactionPickerStore((s) => s.target);
  const active =
    forceVisible ||
    (target?.messageId === messageId &&
      target.conversationId === conversationId &&
      target.kind === kind);

  return (
    <div
      className={cn(
        "absolute -top-3 right-3 z-20 flex items-center gap-0.5 rounded-lg border border-border bg-bg-panel p-0.5 shadow-md",
        active ? "flex" : "hidden group-hover:flex group-focus-within:flex focus-within:flex",
        className,
      )}
    >
      <button
        ref={reactRef}
        type="button"
        className="rounded-md px-2 py-1 text-content-muted hover:bg-bg-hover hover:text-content"
        aria-label={t("message.addReaction")}
        title={t("message.addReaction")}
        aria-haspopup="dialog"
        aria-expanded={active}
        onClick={() => {
          const el = reactRef.current;
          if (!el) return;
          openQuick({
            kind,
            conversationId,
            messageId,
            anchor: rectFromElement(el),
          });
        }}
      >
        <Icon name="smile" size={14} />
      </button>
      {onReply && (
        <button
          type="button"
          onClick={onReply}
          className="rounded-md px-2 py-1 text-xs text-content-muted hover:bg-bg-hover hover:text-content"
        >
          {t("message.reply")}
        </button>
      )}
      {onThread && (
        <button
          type="button"
          onClick={onThread}
          className="hidden rounded-md px-2 py-1 text-xs text-content-muted hover:bg-bg-hover hover:text-content sm:inline"
        >
          {t("message.replyInThread")}
        </button>
      )}
      {onMore && (
        <button
          type="button"
          onClick={onMore}
          className="rounded-md px-2 py-1 text-content-muted hover:bg-bg-hover hover:text-content"
          aria-label={t("common.more", { defaultValue: "More" })}
          title={t("common.more", { defaultValue: "More" })}
        >
          <Icon name="menu" size={14} />
        </button>
      )}
    </div>
  );
}
