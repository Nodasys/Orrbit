import type { ConversationSummaryDTO } from "@orrbit/shared";
import { useTranslation } from "react-i18next";
import { cn } from "../../lib/cn.js";
import { runWithNewTab } from "../../store/tabs.js";
import { Avatar } from "../ui/Avatar.js";
import { LabelBadge, PriorityBadge, StatusBadge } from "../ui/ConversationBadges.js";

export function ConversationListItem({
  conversation,
  active,
  onSelect,
  onToggleResolved,
}: {
  conversation: ConversationSummaryDTO;
  active: boolean;
  onSelect: () => void;
  onToggleResolved: () => void;
}) {
  const { t } = useTranslation();
  const owner = conversation.assignment.user ?? conversation.createdBy;
  const preview =
    conversation.lastMessage?.content ?? conversation.description ?? t("conversations.noMessages");

  return (
    <div
      role="button"
      tabIndex={0}
      onMouseDown={(event) => {
        if (event.button === 1) event.preventDefault();
      }}
      onClick={(event) => void runWithNewTab(event, onSelect)}
      onAuxClick={(event) => {
        if (event.button === 1) void runWithNewTab(event, onSelect);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onSelect();
        }
      }}
      className={cn(
        "group relative mx-2 mb-0.5 cursor-pointer rounded-lg px-2.5 py-2.5 text-left outline-none transition-colors focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-brand",
        active ? "bg-bg-hover" : "hover:bg-bg-hover/60",
      )}
    >
      {active && <span className="absolute inset-y-3 -left-2 w-1 rounded-r-full bg-brand" />}
      <div className="flex gap-2.5">
        <Avatar name={owner.displayName} avatarUrl={owner.avatarUrl} size={32} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span
              className={cn(
                "min-w-0 flex-1 truncate text-[13px] text-content",
                conversation.unreadCount > 0 ? "font-semibold" : "font-medium",
              )}
            >
              {conversation.title}
            </span>
            <time className="shrink-0 text-[11px] tabular-nums text-content-faint">
              {formatRelative(conversation.lastActivityAt)}
            </time>
          </div>
          <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-content-faint">
            <span className="truncate">{conversation.channel?.name ?? conversation.source}</span>
            <span>·</span>
            <span className="truncate">
              {conversation.assignment.user?.displayName ??
                conversation.assignment.team?.name ??
                t("assignment.unassigned")}
            </span>
          </div>
          <p className="mt-1 truncate text-xs text-content-muted">{preview}</p>
          <div className="mt-2 flex min-w-0 items-center gap-1 overflow-hidden">
            <StatusBadge status={conversation.status} />
            <PriorityBadge priority={conversation.priority} />
            {conversation.labels.slice(0, 1).map((label) => (
              <LabelBadge key={label.id} label={label} />
            ))}
            {conversation.unreadCount > 0 && (
              <span className="ml-auto flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-brand px-1 text-[10px] font-bold text-brand-fg">
                {conversation.unreadCount > 99 ? "99+" : conversation.unreadCount}
              </span>
            )}
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onToggleResolved();
              }}
              className="ml-auto hidden rounded-md border border-border bg-bg-raised px-1.5 py-0.5 text-[10.5px] text-content-muted hover:border-brand hover:text-content group-hover:inline group-focus-within:inline"
            >
              {conversation.status === "resolved"
                ? t("conversations.reopen")
                : t("conversations.markResolved")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function formatRelative(value: string): string {
  const difference = Date.now() - new Date(value).getTime();
  const minutes = Math.max(0, Math.floor(difference / 60_000));
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  return days < 7
    ? `${days}d`
    : new Date(value).toLocaleDateString([], { month: "short", day: "numeric" });
}
