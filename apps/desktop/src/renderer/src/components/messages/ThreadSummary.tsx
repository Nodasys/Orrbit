import type { ThreadSummaryDTO } from "@orrbit/shared";
import { useTranslation } from "react-i18next";
import { cn } from "../../lib/cn.js";
import { Avatar } from "../ui/Avatar.js";

interface ThreadSummaryProps {
  summary: ThreadSummaryDTO;
  onOpen: () => void;
  className?: string;
}

export function ThreadSummary({ summary, onOpen, className }: ThreadSummaryProps) {
  const { t } = useTranslation();
  if (summary.replyCount <= 0) return null;

  const label =
    summary.replyCount === 1
      ? t("message.oneReply")
      : t("message.replies", { count: summary.replyCount });

  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        "mt-1 flex items-center gap-2 rounded-md px-1 py-1 text-left text-xs text-brand hover:bg-bg-hover",
        className,
      )}
    >
      <div className="flex -space-x-1">
        {summary.participants.slice(0, 3).map((participant) => (
          <Avatar
            key={participant.id}
            name={participant.displayName}
            avatarUrl={participant.avatarUrl}
            size={18}
            className="ring-1 ring-bg-panel"
          />
        ))}
      </div>
      <span>{label}</span>
      {summary.unreadCount > 0 && (
        <span className="rounded-full bg-brand px-1.5 py-0.5 text-[10px] text-brand-fg">
          {summary.unreadCount}
        </span>
      )}
    </button>
  );
}
