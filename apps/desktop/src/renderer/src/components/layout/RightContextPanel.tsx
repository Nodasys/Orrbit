import type { ConversationPriority, ConversationStatus } from "@orrbit/shared";
import { useChatStore } from "../../store/chat.js";
import { useConversationStore } from "../../store/conversations.js";
import { useUiStore } from "../../store/ui.js";
import { cn } from "../../lib/cn.js";
import { AssignmentSelect } from "../ui/AssignmentSelect.js";
import { Avatar } from "../ui/Avatar.js";
import { LabelBadge, PriorityBadge, StatusBadge } from "../ui/ConversationBadges.js";
import { Icon } from "../ui/Icons.js";

export function RightContextPanel() {
  const open = useUiStore((state) => state.isRightPanelOpen);
  const setOpen = useUiStore((state) => state.setRightPanelOpen);
  const selection = useUiStore((state) => state.activeSelection);
  const conversation = useConversationStore((state) => state.selectedConversation);
  const teams = useConversationStore((state) => state.workspaceTeams);
  const loadingMetadata = useConversationStore((state) => state.loadingMetadata);
  const mutatingWorkflow = useConversationStore((state) => state.mutatingWorkflow);
  const assign = useConversationStore((state) => state.assign);
  const setStatus = useConversationStore((state) => state.setStatus);
  const setPriority = useConversationStore((state) => state.setPriority);
  const addLabel = useConversationStore((state) => state.addLabel);
  const removeLabel = useConversationStore((state) => state.removeLabel);
  const updateConversation = useConversationStore((state) => state.updateConversation);
  const labels = useConversationStore((state) => state.workspaceLabels);
  const channels = useChatStore((state) => state.channels);
  const channel = selection?.kind === "channel"
    ? channels.find((item) => item.id === selection.id) ?? null
    : null;

  return (
    <aside
      className={cn(
        "right-0 top-0 z-30 h-full w-[272px] shrink-0 flex-col border-l border-border bg-bg-raised shadow-2xl xl:static xl:flex xl:shadow-none",
        open ? "absolute flex" : "hidden",
      )}
    >
      <header className="app-drag flex h-11 shrink-0 items-center justify-between border-b border-border px-3">
        <div>
          <h2 className="text-xs font-semibold text-content">Context</h2>
          <p className="text-[10px] text-content-faint">
            {selection?.kind === "conversation" ? "Conversation details" : "Channel details"}
          </p>
        </div>
        <button
          title="Close context panel"
          onClick={() => setOpen(false)}
          className="app-no-drag rounded p-1 text-content-faint hover:bg-bg-hover hover:text-content xl:hidden"
        >
          <Icon name="close" size={14} />
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {selection?.kind === "conversation" && conversation ? (
          <>
            <section className="border-b border-border p-3">
              <div className="flex items-start gap-2.5">
                <Avatar
                  name={conversation.createdBy.displayName}
                  avatarUrl={conversation.createdBy.avatarUrl}
                  size={36}
                />
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-content">
                    {conversation.createdBy.displayName}
                  </p>
                  <p className="truncate text-[10px] text-content-faint">
                    {conversation.createdBy.jobTitle ?? conversation.createdBy.email}
                  </p>
                  <div className="mt-1.5 flex gap-1">
                    <StatusBadge status={conversation.status} />
                    <PriorityBadge priority={conversation.priority} />
                  </div>
                </div>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1">
                <InfoRow label="Email" value={conversation.createdBy.email} />
                <InfoRow label="Phone" value={conversation.createdBy.phone ?? "Not provided"} />
                <InfoRow label="Company" value={conversation.createdBy.company ?? "Not provided"} />
                <InfoRow label="Location" value={conversation.createdBy.location ?? "Not provided"} />
              </div>
              <div className="mt-3 flex gap-1.5">
                <PlaceholderButton label="Email" />
                <PlaceholderButton label="Call" />
                <PlaceholderButton label="Profile" />
              </div>
            </section>

            <ContextSection title="Assignment">
              <AssignmentSelect
                assignment={conversation.assignment}
                teams={teams}
                disabled={loadingMetadata || mutatingWorkflow}
                onChange={(value) => void assign(value)}
              />
            </ContextSection>

            <ContextSection title="Workflow">
              <label className="mb-2 block text-[10px] text-content-faint">
                Status
                <select
                  value={conversation.status}
                  disabled={mutatingWorkflow}
                  onChange={(event) => void setStatus(event.target.value as ConversationStatus)}
                  className="mt-1 h-8 w-full rounded-md border border-border bg-bg-raised px-2 text-xs capitalize text-content outline-none focus:border-brand"
                >
                  {(["open", "pending", "resolved", "archived"] as const).map((value) => <option key={value}>{value}</option>)}
                </select>
              </label>
              <label className="mb-2 block text-[10px] text-content-faint">
                Priority
                <select
                  value={conversation.priority}
                  disabled={mutatingWorkflow}
                  onChange={(event) => void setPriority(event.target.value as ConversationPriority)}
                  className="mt-1 h-8 w-full rounded-md border border-border bg-bg-raised px-2 text-xs capitalize text-content outline-none focus:border-brand"
                >
                  {(["low", "normal", "high", "urgent"] as const).map((value) => <option key={value}>{value}</option>)}
                </select>
              </label>
              <label className="block text-[10px] text-content-faint">
                Due date
                <input
                  type="datetime-local"
                  disabled={mutatingWorkflow}
                  value={toLocalDateTime(conversation.dueAt)}
                  onChange={(event) => void updateConversation(conversation.id, {
                    dueAt: event.target.value ? new Date(event.target.value).toISOString() : null,
                  })}
                  className="mt-1 h-8 w-full rounded-md border border-border bg-bg-raised px-2 text-[11px] text-content outline-none focus:border-brand"
                />
              </label>
              <p className="mt-2 text-[10px] text-content-faint">SLA tracking is not available yet.</p>
            </ContextSection>

            <ContextSection title="Labels">
              <div className="flex flex-wrap gap-1">
                {conversation.labels.length ? (
                  conversation.labels.map((label) => (
                    <button
                      key={label.id}
                      disabled={mutatingWorkflow}
                      onClick={() => void removeLabel(label.id)}
                      title={`Remove ${label.name}`}
                      className="rounded focus:outline-none focus:ring-1 focus:ring-brand"
                    >
                      <LabelBadge label={label} />
                    </button>
                  ))
                ) : (
                  <span className="text-[11px] text-content-faint">No labels</span>
                )}
              </div>
              <select
                aria-label="Add label"
                value=""
                disabled={mutatingWorkflow || labels.every((label) => conversation.labels.some((current) => current.id === label.id))}
                onChange={(event) => {
                  if (event.target.value) void addLabel(event.target.value);
                }}
                className="mt-2 h-8 w-full rounded-md border border-border bg-bg-raised px-2 text-[11px] text-content outline-none focus:border-brand disabled:opacity-50"
              >
                <option value="">Add label…</option>
                {labels.filter((label) => !conversation.labels.some((current) => current.id === label.id)).map((label) => (
                  <option key={label.id} value={label.id}>{label.name}</option>
                ))}
              </select>
            </ContextSection>

            <ContextSection title="Information">
              <InfoRow label="Source" value={conversation.source} />
              <InfoRow label="Channel" value={conversation.channel?.name ?? "None"} />
              <InfoRow label="Type" value={conversation.kind.replaceAll("_", " ")} />
              <InfoRow label="Participants" value={String(conversation.participantCount)} />
              <InfoRow label="Private notes" value={String(conversation.privateNoteCount)} />
              <InfoRow
                label="Created"
                value={new Date(conversation.createdAt).toLocaleDateString()}
              />
              <InfoRow
                label="Last activity"
                value={new Date(conversation.lastActivityAt).toLocaleString()}
              />
            </ContextSection>

            <ContextSection title="Participants">
              <div className="space-y-2">
                {conversation.participants.slice(0, 6).map(({ user }) => (
                  <div key={user.id} className="flex items-center gap-2">
                    <Avatar name={user.displayName} avatarUrl={user.avatarUrl} size={24} />
                    <div className="min-w-0">
                      <p className="truncate text-[11px] text-content">{user.displayName}</p>
                      <p className="truncate text-[9px] text-content-faint">{user.email}</p>
                    </div>
                  </div>
                ))}
              </div>
            </ContextSection>
          </>
        ) : channel ? (
          <div className="p-4">
            <div className="flex h-10 w-10 items-center justify-center rounded-md border border-border bg-bg text-brand">
              <Icon name={channel.type === "private" ? "lock" : "hash"} size={18} />
            </div>
            <h3 className="mt-3 text-sm font-semibold text-content">{channel.name}</h3>
            <p className="mt-1 text-xs leading-5 text-content-muted">
              {channel.topic ?? "No channel topic has been added."}
            </p>
            <div className="mt-4 border-t border-border pt-3">
              <InfoRow label="Visibility" value={channel.type} />
              <InfoRow label="Created" value={new Date(channel.createdAt).toLocaleDateString()} />
            </div>
          </div>
        ) : (
          <div className="flex h-full flex-col items-center justify-center px-5 text-center">
            <Icon name="menu" size={20} className="text-content-faint" />
            <p className="mt-2 text-xs text-content-muted">Select an item to inspect its context.</p>
          </div>
        )}
      </div>
    </aside>
  );
}

function ContextSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-b border-border p-3">
      <h3 className="mb-2 text-[10px] font-bold uppercase tracking-[0.13em] text-content-faint">{title}</h3>
      {children}
    </section>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 py-1 text-[11px]">
      <span className="text-content-faint">{label}</span>
      <span className="truncate capitalize text-content-muted">{value}</span>
    </div>
  );
}

function PlaceholderButton({ label }: { label: string }) {
  return (
    <button
      type="button"
      disabled
      title={`${label} action is not available yet`}
      className="flex-1 rounded-md border border-border bg-bg px-2 py-1.5 text-[10px] text-content-faint disabled:cursor-not-allowed disabled:opacity-55"
    >
      {label}
    </button>
  );
}

function toLocalDateTime(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}
