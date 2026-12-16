import type { ConversationDTO, ConversationStatus } from "@orrbit/shared";
import { useTranslation } from "react-i18next";
import { useConversationStore } from "../../store/conversations.js";
import { useUiStore } from "../../store/ui.js";
import { PriorityBadge } from "../ui/ConversationBadges.js";
import { HeaderIconButton, ShowSidebarButton } from "../layout/LayoutPanelControls.js";

export function ConversationHeader({ conversation }: { conversation: ConversationDTO }) {
  const { t } = useTranslation();
  const rightPanelOpen = useUiStore((state) => state.isRightPanelOpen);
  const setRightPanelOpen = useUiStore((state) => state.setRightPanelOpen);
  const setStatus = useConversationStore((state) => state.setStatus);
  const busy = useConversationStore((state) => state.mutatingWorkflow);

  return (
    <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border-subtle px-3">
      <ShowSidebarButton />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <h1 className="truncate text-sm font-semibold leading-5 text-content">
            {conversation.title}
          </h1>
          <PriorityBadge priority={conversation.priority} />
        </div>
        <p className="truncate text-[11px] leading-4 text-content-faint">
          {conversation.channel?.name ?? conversation.source} ·{" "}
          {t("conversations.participantsCount", { count: conversation.participantCount })}
        </p>
      </div>
      <div
        className="flex shrink-0 rounded-md border border-border bg-bg-raised p-0.5"
        aria-label={t("conversations.statusLabel")}
      >
        {(["open", "pending", "resolved"] as ConversationStatus[]).map((status) => (
          <button
            key={status}
            disabled={busy}
            onClick={() => void setStatus(status)}
            aria-pressed={conversation.status === status}
            className={`rounded px-2 py-1 text-[11px] font-medium capitalize ${conversation.status === status ? "bg-bg-hover text-content shadow-sm" : "text-content-faint hover:text-content"}`}
          >
            {t(`status.${status}`)}
          </button>
        ))}
      </div>
      <HeaderIconButton
        icon="info"
        label={rightPanelOpen ? t("conversations.hideDetails") : t("conversations.showDetails")}
        pressed={rightPanelOpen}
        onClick={() => setRightPanelOpen(!rightPanelOpen)}
      />
    </header>
  );
}
