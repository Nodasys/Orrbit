import { type ButtonHTMLAttributes, forwardRef, useRef } from "react";
import { useTranslation } from "react-i18next";
import { rectFromElement } from "../../lib/anchored-popover.js";
import { cn } from "../../lib/cn.js";
import {
  type ReactionConversationKind,
  useReactionPickerStore,
} from "../../store/reactionPicker.js";
import { Icon, type IconName } from "../ui/Icons.js";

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
        "absolute -top-4 right-4 z-20 flex items-center gap-0.5 rounded-xl border border-border bg-bg-panel p-1 shadow-theme",
        "transition-[opacity,transform] duration-150 ease-out",
        active
          ? "translate-y-0 opacity-100"
          : "pointer-events-none translate-y-1 opacity-0 focus-within:pointer-events-auto focus-within:translate-y-0 focus-within:opacity-100 group-focus-within:pointer-events-auto group-focus-within:translate-y-0 group-focus-within:opacity-100 group-hover:pointer-events-auto group-hover:translate-y-0 group-hover:opacity-100",
        className,
      )}
    >
      <ToolbarIcon
        ref={reactRef}
        icon="smile"
        label={t("message.addReaction")}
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
      />
      {onReply && <ToolbarIcon icon="reply" label={t("message.reply")} onClick={onReply} />}
      {onThread && (
        <ToolbarIcon icon="message" label={t("message.replyInThread")} onClick={onThread} />
      )}
      {onMore && (
        <ToolbarIcon
          icon="more"
          label={t("common.more", { defaultValue: "More" })}
          onClick={(event) => onMore(event)}
        />
      )}
    </div>
  );
}

const ToolbarIcon = forwardRef<
  HTMLButtonElement,
  Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> & { icon: IconName; label: string }
>(function ToolbarIcon({ icon, label, ...props }, ref) {
  return (
    <button
      ref={ref}
      type="button"
      aria-label={label}
      title={label}
      className="flex h-7 w-7 items-center justify-center rounded-lg text-content-muted transition-colors hover:bg-bg-hover hover:text-content"
      {...props}
    >
      <Icon name={icon} size={16} />
    </button>
  );
});
