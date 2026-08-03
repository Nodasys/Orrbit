import type { ConversationDTO, ConversationPriority, ConversationStatus } from "@orrbit/shared";
import { useTranslation } from "react-i18next";
import { useConversationStore } from "../../store/conversations.js";
import { useUiStore } from "../../store/ui.js";
import { AssignmentSelect } from "../ui/AssignmentSelect.js";
import { PriorityBadge, StatusBadge } from "../ui/ConversationBadges.js";
import { Icon } from "../ui/Icons.js";

export function ConversationHeader({ conversation }: { conversation: ConversationDTO }) {
  const { t } = useTranslation();
  const rightPanelOpen = useUiStore((state) => state.isRightPanelOpen);
  const setRightPanelOpen = useUiStore((state) => state.setRightPanelOpen);
  const teams = useConversationStore((state) => state.workspaceTeams);
  const assign = useConversationStore((state) => state.assign);
  const setStatus = useConversationStore((state) => state.setStatus);
  const setPriority = useConversationStore((state) => state.setPriority);
  const busy = useConversationStore((state) => state.mutatingWorkflow);

  return (
    <header className="app-drag flex min-h-12 shrink-0 items-center gap-3 border-b border-border bg-bg-panel px-3 py-1">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <h1 className="truncate text-xs font-semibold text-content">{conversation.title}</h1>
          <StatusBadge status={conversation.status} />
          <PriorityBadge priority={conversation.priority} />
        </div>
        <p className="mt-0.5 truncate text-[10px] text-content-faint">
          {conversation.channel?.name ?? conversation.source} ·{" "}
          {t("conversations.participantsCount", { count: conversation.participantCount })}
        </p>
      </div>
      <div className="app-no-drag hidden w-40 lg:block">
        <AssignmentSelect
          assignment={conversation.assignment}
          teams={teams}
          disabled={busy}
          onChange={(value) => void assign(value)}
        />
      </div>
      <select
        aria-label={t("conversations.priorityLabel")}
        value={conversation.priority}
        disabled={busy}
        onChange={(event) => void setPriority(event.target.value as ConversationPriority)}
        className="app-no-drag hidden h-8 rounded-md border border-border bg-bg-raised px-2 text-[11px] capitalize text-content outline-none hover:border-content-faint md:block"
      >
        {(["low", "normal", "high", "urgent"] as const).map((priority) => (
          <option key={priority} value={priority}>
            {t(`priority.${priority}`)}
          </option>
        ))}
      </select>
      <div
        className="app-no-drag flex rounded-md border border-border bg-bg-raised p-0.5"
        aria-label={t("conversations.statusLabel")}
      >
        {(["open", "pending", "resolved"] as ConversationStatus[]).map((status) => (
          <button
            key={status}
            disabled={busy}
            onClick={() => void setStatus(status)}
            aria-pressed={conversation.status === status}
            className={`rounded px-2 py-1 text-[10px] font-medium capitalize ${conversation.status === status ? "bg-selected text-selected-fg" : "text-content-faint hover:bg-bg-hover hover:text-content"}`}
          >
            {t(`status.${status}`)}
          </button>
        ))}
      </div>
      <button
        disabled
        title={t("conversations.moreActionsTitle")}
        aria-label={t("conversations.moreActionsUnavailable")}
        className="app-no-drag rounded-md border border-border p-1.5 text-content-faint disabled:cursor-not-allowed disabled:opacity-45"
      >
        <Icon name="menu" size={14} />
      </button>
      <button
        title={rightPanelOpen ? t("conversations.hideDetails") : t("conversations.showDetails")}
        onClick={() => setRightPanelOpen(!rightPanelOpen)}
        className="app-no-drag rounded-md border border-border p-1.5 text-content-faint hover:bg-bg-hover hover:text-content 2xl:hidden"
      >
        <Icon name="menu" size={14} />
      </button>
    </header>
  );
}
