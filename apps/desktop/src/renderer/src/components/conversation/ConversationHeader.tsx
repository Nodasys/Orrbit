import type { ConversationDTO, ConversationPriority, ConversationStatus } from "@orrbit/shared";
import { useConversationStore } from "../../store/conversations.js";
import { useUiStore } from "../../store/ui.js";
import { AssignmentSelect } from "../ui/AssignmentSelect.js";
import { Icon } from "../ui/Icons.js";
import { PriorityBadge, StatusBadge } from "../ui/ConversationBadges.js";

export function ConversationHeader({ conversation }: { conversation: ConversationDTO }) {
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
          {conversation.channel?.name ?? conversation.source} · {conversation.participantCount} participants
        </p>
      </div>
      <div className="app-no-drag hidden w-40 lg:block">
        <AssignmentSelect assignment={conversation.assignment} teams={teams} disabled={busy} onChange={(value) => void assign(value)} />
      </div>
      <select
        aria-label="Conversation priority"
        value={conversation.priority}
        disabled={busy}
        onChange={(event) => void setPriority(event.target.value as ConversationPriority)}
        className="app-no-drag hidden h-8 rounded-md border border-border bg-bg-raised px-2 text-[11px] capitalize text-content outline-none hover:border-content-faint md:block"
      >
        {(["low", "normal", "high", "urgent"] as const).map((priority) => <option key={priority}>{priority}</option>)}
      </select>
      <div className="app-no-drag flex rounded-md border border-border bg-bg-raised p-0.5" aria-label="Conversation status">
        {(["open", "pending", "resolved"] as ConversationStatus[]).map((status) => (
          <button
            key={status}
            disabled={busy}
            onClick={() => void setStatus(status)}
            aria-pressed={conversation.status === status}
            className={`rounded px-2 py-1 text-[10px] font-medium capitalize ${conversation.status === status ? "bg-brand-muted text-brand" : "text-content-faint hover:bg-bg-hover hover:text-content"}`}
          >
            {status}
          </button>
        ))}
      </div>
      <button
        disabled
        title="More actions are not available yet"
        aria-label="More conversation actions (not available)"
        className="app-no-drag rounded-md border border-border p-1.5 text-content-faint disabled:cursor-not-allowed disabled:opacity-45"
      >
        <Icon name="menu" size={14} />
      </button>
      <button
        title={rightPanelOpen ? "Hide details" : "Show details"}
        onClick={() => setRightPanelOpen(!rightPanelOpen)}
        className="app-no-drag rounded-md border border-border p-1.5 text-content-faint hover:bg-bg-hover hover:text-content 2xl:hidden"
      >
        <Icon name="menu" size={14} />
      </button>
    </header>
  );
}
