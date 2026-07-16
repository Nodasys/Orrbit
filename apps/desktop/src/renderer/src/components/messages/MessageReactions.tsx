import type { ReactionSummaryDTO } from "@orrbit/shared";
import { cn } from "../../lib/cn.js";

interface MessageReactionsProps {
  reactions: ReactionSummaryDTO[];
  onToggle: (emoji: string) => void;
  className?: string;
}

/** Existing reaction chips only — add via hover toolbar / context menu. */
export function MessageReactions({
  reactions,
  onToggle,
  className,
}: MessageReactionsProps) {
  if (reactions.length === 0) return null;

  return (
    <div className={cn("mt-1 flex flex-wrap items-center gap-1", className)}>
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
    </div>
  );
}
