import type { ReactionSummaryDTO } from "@orrbit/shared";
import { useTranslation } from "react-i18next";
import { cn } from "../../lib/cn.js";

interface MessageReactionsProps {
  reactions: ReactionSummaryDTO[];
  onToggle: (emoji: string) => void;
  className?: string;
}

function reactionTooltip(
  reaction: ReactionSummaryDTO,
  t: (key: string, options?: Record<string, unknown>) => string,
): string {
  const names = (reaction.recentUsers ?? []).map((user) => user.displayName).filter(Boolean);
  if (names.length === 0) {
    return t("message.reactionCount", {
      count: reaction.count,
      emoji: reaction.emoji,
      defaultValue: "{{count}} reacted with {{emoji}}",
    });
  }
  if (names.length === 1) {
    return t("message.reactionOne", {
      name: names[0],
      emoji: reaction.emoji,
      defaultValue: "{{name}} reacted with {{emoji}}",
    });
  }
  if (names.length === 2) {
    return t("message.reactionTwo", {
      a: names[0],
      b: names[1],
      emoji: reaction.emoji,
      defaultValue: "{{a}} and {{b}} reacted with {{emoji}}",
    });
  }
  const rest = Math.max(0, reaction.count - 2);
  return t("message.reactionMany", {
    a: names[0],
    b: names[1],
    count: rest,
    emoji: reaction.emoji,
    defaultValue: "{{a}}, {{b}} and {{count}} others reacted with {{emoji}}",
  });
}

/** Existing reaction chips — add via hover toolbar / context menu. */
export function MessageReactions({ reactions, onToggle, className }: MessageReactionsProps) {
  const { t } = useTranslation();
  if (reactions.length === 0) return null;

  return (
    <div className={cn("mt-1.5 flex flex-wrap items-center gap-1", className)} role="group">
      {reactions.map((reaction) => {
        const tip = reactionTooltip(reaction, t);
        return (
          <button
            key={reaction.emojiUnified || reaction.emoji}
            type="button"
            onClick={() => onToggle(reaction.emoji)}
            title={tip}
            aria-label={tip}
            aria-pressed={reaction.reactedByCurrentUser}
            className={cn(
              "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs transition-colors",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50",
              reaction.reactedByCurrentUser
                ? "border-brand/45 bg-brand/15 text-content ring-1 ring-brand/20"
                : "border-border/80 bg-bg-raised/80 text-content-muted hover:border-border hover:bg-bg-hover hover:text-content",
            )}
          >
            <span className="text-sm leading-none" aria-hidden>
              {reaction.emoji}
            </span>
            <span className="min-w-[0.75rem] text-[11px] font-medium tabular-nums">
              {reaction.count}
            </span>
          </button>
        );
      })}
    </div>
  );
}
