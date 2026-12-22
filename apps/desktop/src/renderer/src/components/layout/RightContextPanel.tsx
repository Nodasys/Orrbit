import type { ConversationPriority, ConversationStatus, ConversationUserDTO } from "@orrbit/shared";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { copyToClipboard } from "../../lib/clipboard.js";
import { cn } from "../../lib/cn.js";
import { isFeatureEnabled } from "../../lib/feature-flags.js";
import { useAuthStore } from "../../store/auth.js";
import { useChatStore } from "../../store/chat.js";
import { useConversationStore } from "../../store/conversations.js";
import { useDmStore } from "../../store/dm.js";
import { usePanelWidth } from "../../store/panelWidths.js";
import { useToastStore } from "../../store/toast.js";
import { useUiStore } from "../../store/ui.js";
import { profileAnchorFromEvent, useUserProfileStore } from "../../store/userProfile.js";
import { useVoiceStore } from "../../store/voice.js";
import { AssignmentSelect } from "../ui/AssignmentSelect.js";
import { Avatar } from "../ui/Avatar.js";
import { LabelBadge, PriorityBadge, StatusBadge } from "../ui/ConversationBadges.js";
import { Icon, type IconName } from "../ui/Icons.js";
import { PanelResizeHandle } from "./PanelResizeHandle.js";

export function RightContextPanel() {
  const { t } = useTranslation();
  const selection = useUiStore((state) => state.activeSelection);
  const presence = useChatStore((state) => state.presence);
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

  const width = usePanelWidth("context");

  return (
    <aside
      style={{ width }}
      className="relative flex h-full shrink-0 flex-col border-l border-border-subtle bg-bg-raised"
    >
      <PanelResizeHandle panel="context" edge="left" />
      <header className="flex h-12 shrink-0 items-center border-b border-border-subtle px-4">
        <h2 className="text-[13px] font-semibold text-content">
          {t("context.conversationDetails")}
        </h2>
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
                <InfoRow
                  label={t("context.email")}
                  value={
                    conversation.createdBy.email ||
                    t("members.emailHidden", { defaultValue: "Email hidden" })
                  }
                />
                <InfoRow
                  label={t("context.phone")}
                  value={conversation.createdBy.phone ?? t("common.notProvided")}
                />
                <InfoRow
                  label={t("context.company")}
                  value={conversation.createdBy.company ?? t("common.notProvided")}
                />
                <InfoRow
                  label={t("context.location")}
                  value={conversation.createdBy.location ?? t("common.notProvided")}
                />
              </div>
              <div className="mt-3 flex gap-1.5">
                <ContactActions person={conversation.createdBy} />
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
                    <option key={value} value={value}>
                      {t(`status.${value}`)}
                    </option>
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
                    <option key={value} value={value}>
                      {t(`priority.${value}`)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-[10px] text-content-faint">
                {t("context.dueDate")}
                <input
                  type="datetime-local"
                  disabled={mutatingWorkflow}
                  value={toLocalDateTime(conversation.dueAt)}
                  onChange={(event) =>
                    void updateConversation(conversation.id, {
                      dueAt: event.target.value ? new Date(event.target.value).toISOString() : null,
                    })
                  }
                  className="mt-1 h-8 w-full rounded-md border border-border bg-bg-raised px-2 text-[11px] text-content outline-none focus:border-brand"
                />
              </label>
              <DueState dueAt={conversation.dueAt} status={conversation.status} />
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
                disabled={
                  mutatingWorkflow ||
                  labels.every((label) =>
                    conversation.labels.some((current) => current.id === label.id),
                  )
                }
                onChange={(event) => {
                  if (event.target.value) void addLabel(event.target.value);
                }}
                className="mt-2 h-8 w-full rounded-md border border-border bg-bg-raised px-2 text-[11px] text-content outline-none focus:border-brand disabled:opacity-50"
              >
                <option value="">{t("context.addLabel")}</option>
                {labels
                  .filter(
                    (label) => !conversation.labels.some((current) => current.id === label.id),
                  )
                  .map((label) => (
                    <option key={label.id} value={label.id}>
                      {label.name}
                    </option>
                  ))}
              </select>
            </ContextSection>

            <ContextSection title={t("context.information")}>
              <InfoRow label={t("context.source")} value={conversation.source} />
              <InfoRow
                label={t("context.channel")}
                value={conversation.channel?.name ?? t("common.none")}
              />
              <InfoRow label={t("context.type")} value={conversation.kind.replaceAll("_", " ")} />
              <InfoRow
                label={t("context.participants")}
                value={String(conversation.participantCount)}
              />
              <InfoRow
                label={t("context.privateNotes")}
                value={String(conversation.privateNoteCount)}
              />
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
                    <Avatar
                      name={user.displayName}
                      avatarUrl={user.avatarUrl}
                      size={24}
                      status={presence[user.id]}
                    />
                    <div className="min-w-0">
                      <p className="truncate text-[11px] text-content">{user.displayName}</p>
                      <p className="truncate text-[9px] text-content-faint">{user.email}</p>
                    </div>
                  </div>
                ))}
              </div>
            </ContextSection>
          </>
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
      <h3 className="mb-2 text-[12px] font-semibold text-content-faint">{title}</h3>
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

function ContactActions({ person }: { person: ConversationUserDTO }) {
  const { t } = useTranslation();
  const selfId = useAuthStore((state) => state.user?.id);
  const voiceOn = isFeatureEnabled("voiceCalls");
  const [calling, setCalling] = useState(false);
  const self = person.id === selfId;

  const copyEmail = async () => {
    await copyToClipboard(person.email);
    useToastStore.getState().push(t("context.emailCopied"), "success");
  };

  const call = async () => {
    setCalling(true);
    try {
      const conversationId = await useDmStore.getState().resolveOrCreateDirect(person.id);
      if (conversationId) {
        await useVoiceStore.getState().startCall(conversationId, "VOICE", person.displayName);
      }
    } finally {
      setCalling(false);
    }
  };

  return (
    <>
      <ContactButton
        icon="at"
        label={t("context.actionEmail")}
        title={person.email ? t("context.copyEmail") : t("members.emailHidden")}
        disabled={!person.email}
        onClick={() => void copyEmail()}
      />
      <ContactButton
        icon="phone"
        label={t("context.actionCall")}
        title={t("context.callPerson", { name: person.displayName })}
        disabled={self || !voiceOn || calling}
        onClick={() => void call()}
      />
      <ContactButton
        icon="user"
        label={t("context.actionProfile")}
        title={t("context.openProfile")}
        onClick={(event) =>
          useUserProfileStore.getState().openProfile(person.id, profileAnchorFromEvent(event))
        }
      />
    </>
  );
}

function ContactButton({
  icon,
  label,
  title,
  disabled,
  onClick,
}: {
  icon: IconName;
  label: string;
  title: string;
  disabled?: boolean;
  onClick: (event: React.MouseEvent<HTMLButtonElement>) => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      title={title}
      onClick={onClick}
      className="flex flex-1 items-center justify-center gap-1.5 rounded-md border border-border bg-bg px-2 py-1.5 text-[10px] font-medium text-content-muted transition-colors hover:border-border-strong hover:bg-bg-hover hover:text-content focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/60 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-bg"
    >
      <Icon name={icon} size={12} />
      {label}
    </button>
  );
}

/** Overdue when the due date passed and the conversation is still being worked on. */
function DueState({ dueAt, status }: { dueAt: string | null; status: ConversationStatus }) {
  const { t, i18n } = useTranslation();
  if (!dueAt || status === "resolved" || status === "archived") return null;
  const due = new Date(dueAt);
  const overdue = due.getTime() < Date.now();
  const when = new Intl.DateTimeFormat(i18n.language, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(due);
  return (
    <p
      className={cn(
        "mt-2 flex items-center gap-1 text-[10px]",
        overdue ? "font-medium text-danger-fg" : "text-content-faint",
      )}
    >
      <Icon name={overdue ? "alert" : "clock"} size={11} />
      {overdue ? t("context.overdueSince", { when }) : t("context.dueOn", { when })}
    </p>
  );
}

function toLocalDateTime(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}
