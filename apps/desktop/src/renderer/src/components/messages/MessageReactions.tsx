import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { ReactionSummaryDTO } from "@orrbit/shared";
import { cn } from "../../lib/cn.js";
import { EmojiPickerPopover } from "./EmojiPicker.js";

interface MessageReactionsProps {
  reactions: ReactionSummaryDTO[];
  recentEmojis?: string[];
  onToggle: (emoji: string) => void;
  className?: string;
}

export function MessageReactions({
  reactions,
  recentEmojis = [],
  onToggle,
  className,
}: MessageReactionsProps) {
  const { t } = useTranslation();
  const [pickerOpen, setPickerOpen] = useState(false);

  return (
    <div className={cn("relative mt-1 flex flex-wrap items-center gap-1", className)}>
      {reactions.map((reaction) => (
        <button
          key={reaction.emojiUnified}
          type="button"
          onClick={() => onToggle(reaction.emoji)}
          className={cn(
            "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs",
            reaction.reactedByCurrentUser
              ? "border-brand/40 bg-brand/15 text-content"
              : "border-border bg-bg-raised text-content-muted hover:bg-bg-hover",
          )}
          title={reaction.recentUsers?.map((user) => user.displayName).join(", ")}
        >
          <span>{reaction.emoji}</span>
          <span>{reaction.count}</span>
        </button>
      ))}
      <div className="relative">
        <button
          type="button"
          onClick={() => setPickerOpen((open) => !open)}
          className="rounded-full border border-border px-2 py-0.5 text-xs text-content-faint hover:bg-bg-hover hover:text-content"
        >
          {t("message.addReaction")}
        </button>
        <EmojiPickerPopover
          open={pickerOpen}
          mode="react"
          recentEmojis={recentEmojis}
          onSelect={(emoji) => {
            onToggle(emoji);
            setPickerOpen(false);
          }}
          onClose={() => setPickerOpen(false)}
        />
      </div>
    </div>
  );
}
