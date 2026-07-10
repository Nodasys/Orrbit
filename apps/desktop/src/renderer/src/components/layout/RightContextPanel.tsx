import { useTranslation } from "react-i18next";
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
  const { t } = useTranslation();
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
          <h2 className="text-xs font-semibold text-content">{t("context.title")}</h2>
          <p className="text-[10px] text-content-faint">
            {selection?.kind === "conversation" ? t("context.conversationDetails") : t("context.channelDetails")}
          </p>
        </div>
        <button
          title={t("context.closePanel")}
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
                <InfoRow label={t("context.email")} value={conversation.createdBy.email} />
                <InfoRow label={t("context.phone")} value={conversation.createdBy.phone ?? t("common.notProvided")} />
                <InfoRow label={t("context.company")} value={conversation.createdBy.company ?? t("common.notProvided")} />
                <InfoRow label={t("context.location")} value={conversation.createdBy.location ?? t("common.notProvided")} />
              </div>
              <div className="mt-3 flex gap-1.5">
                <PlaceholderButton labelKey="context.actionEmail" />
                <PlaceholderButton labelKey="context.actionCall" />
                <PlaceholderButton labelKey="context.actionProfile" />
              </div>
            </section>

            <ContextSection title={t("context.assignment")}>
              <AssignmentSelect
                assignment={conversation.assignment}
                teams={teams}
                disabled={loadingMetadata || mutatingWorkflow}
                onChange={(value) => void assign(value)}
              />
            </ContextSection>

            <ContextSection title={t("context.workflow")}>
              <label className="mb-2 block text-[10px] text-content-faint">
                {t("context.status")}
                <select
                  value={conversation.status}
                  disabled={mutatingWorkflow}
                  onChange={(event) => void setStatus(event.target.value as ConversationStatus)}
                  className="mt-1 h-8 w-full rounded-md border border-border bg-bg-raised px-2 text-xs capitalize text-content outline-none focus:border-brand"
                >
                  {(["open", "pending", "resolved", "archived"] as const).map((value) => (
                    <option key={value} value={value}>{t(`status.${value}`)}</option>
                  ))}
                </select>
              </label>
              <label className="mb-2 block text-[10px] text-content-faint">
                {t("context.priority")}
                <select
                  value={conversation.priority}
                  disabled={mutatingWorkflow}
                  onChange={(event) => void setPriority(event.target.value as ConversationPriority)}
                  className="mt-1 h-8 w-full rounded-md border border-border bg-bg-raised px-2 text-xs capitalize text-content outline-none focus:border-brand"
                >
                  {(["low", "normal", "high", "urgent"] as const).map((value) => (
                    <option key={value} value={value}>{t(`priority.${value}`)}</option>
                  ))}
                </select>
              </label>
              <label className="block text-[10px] text-content-faint">
                {t("context.dueDate")}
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
              <p className="mt-2 text-[10px] text-content-faint">{t("context.slaUnavailable")}</p>
            </ContextSection>

            <ContextSection title={t("context.labels")}>
              <div className="flex flex-wrap gap-1">
                {conversation.labels.length ? (
                  conversation.labels.map((label) => (
                    <button
                      key={label.id}
                      disabled={mutatingWorkflow}
                      onClick={() => void removeLabel(label.id)}
                      title={t("context.removeLabel", { name: label.name })}
                      className="rounded focus:outline-none focus:ring-1 focus:ring-brand"
                    >
                      <LabelBadge label={label} />
                    </button>
                  ))
                ) : (
                  <span className="text-[11px] text-content-faint">{t("context.noLabels")}</span>
                )}
              </div>
              <select
                aria-label={t("context.addLabel")}
                value=""
                disabled={mutatingWorkflow || labels.every((label) => conversation.labels.some((current) => current.id === label.id))}
                onChange={(event) => {
                  if (event.target.value) void addLabel(event.target.value);
                }}
                className="mt-2 h-8 w-full rounded-md border border-border bg-bg-raised px-2 text-[11px] text-content outline-none focus:border-brand disabled:opacity-50"
              >
                <option value="">{t("context.addLabel")}</option>
                {labels.filter((label) => !conversation.labels.some((current) => current.id === label.id)).map((label) => (
                  <option key={label.id} value={label.id}>{label.name}</option>
                ))}
              </select>
            </ContextSection>

            <ContextSection title={t("context.information")}>
              <InfoRow label={t("context.source")} value={conversation.source} />
              <InfoRow label={t("context.channel")} value={conversation.channel?.name ?? t("common.none")} />
              <InfoRow label={t("context.type")} value={conversation.kind.replaceAll("_", " ")} />
              <InfoRow label={t("context.participants")} value={String(conversation.participantCount)} />
              <InfoRow label={t("context.privateNotes")} value={String(conversation.privateNoteCount)} />
              <InfoRow
                label={t("context.created")}
                value={new Date(conversation.createdAt).toLocaleDateString()}
              />
              <InfoRow
                label={t("context.lastActivity")}
                value={new Date(conversation.lastActivityAt).toLocaleString()}
              />
            </ContextSection>

            <ContextSection title={t("context.participantsSection")}>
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
              {channel.topic ?? t("context.noTopic")}
            </p>
            <div className="mt-4 border-t border-border pt-3">
              <InfoRow label={t("context.visibility")} value={t(`channels.${channel.type}`)} />
              <InfoRow label={t("context.created")} value={new Date(channel.createdAt).toLocaleDateString()} />
            </div>
          </div>
        ) : (
          <div className="flex h-full flex-col items-center justify-center px-5 text-center">
            <Icon name="menu" size={20} className="text-content-faint" />
            <p className="mt-2 text-xs text-content-muted">{t("context.emptySelection")}</p>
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

function PlaceholderButton({ labelKey }: { labelKey: string }) {
  const { t } = useTranslation();
  const label = t(labelKey);
  return (
    <button
      type="button"
      disabled
      title={t("context.actionUnavailable", { label })}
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
