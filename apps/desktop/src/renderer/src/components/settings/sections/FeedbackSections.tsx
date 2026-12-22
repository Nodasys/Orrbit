import {
  FEEDBACK_LIMITS,
  FEEDBACK_STATUSES,
  type FeedbackDTO,
  type FeedbackKind,
  type FeedbackStatus,
  type ListIdeasQuery,
} from "@orrbit/shared";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../../lib/api.js";
import { cn } from "../../../lib/cn.js";
import { fieldClass, selectFieldClass, textareaClass } from "../../../lib/fieldStyles.js";
import { getUserFacingErrorMessage } from "../../../lib/user-facing-error.js";
import { useConnectionStore } from "../../../store/connection.js";
import { useToastStore } from "../../../store/toast.js";
import { useUiStore } from "../../../store/ui.js";
import { Avatar } from "../../ui/Avatar.js";
import { Button } from "../../ui/Button.js";
import { Icon } from "../../ui/Icons.js";
import {
  ConfirmDialog,
  SectionNavLink,
  SegmentedControl,
  SettingsCard,
  SettingsSection,
} from "../SettingsControls.js";

type Diagnostics = Record<string, string | number | boolean | null>;

/** Technical facts only: versions, system, connection. Nothing the person wrote or owns. */
async function collectDiagnostics(): Promise<Diagnostics> {
  const connection = useConnectionStore.getState();
  const base: Diagnostics = {
    language: navigator.language.slice(0, 20),
    connection: connection.phase,
    realtime: connection.socketConnected,
    screen: `${window.screen.width}×${window.screen.height}`,
  };
  try {
    const { application } = await window.orrbit.diagnostics.get();
    return {
      appVersion: application.version,
      channel: application.channel,
      system: application.operatingSystem.slice(0, 120),
      electron: application.electronVersion,
      uptimeMinutes: Math.round(application.uptimeSeconds / 60),
      safeMode: application.safeMode,
      hardwareAcceleration: application.hardwareAcceleration,
      ...base,
    };
  } catch {
    return base;
  }
}

const STATUS_TONE: Record<FeedbackStatus, string> = {
  new: "bg-bg-hover text-content-muted",
  planned: "bg-brand/15 text-brand",
  in_progress: "bg-warning/15 text-warning",
  done: "bg-success/15 text-success",
  declined: "bg-danger/10 text-danger-fg",
};

function StatusPill({ status }: { status: FeedbackStatus }) {
  const { t } = useTranslation();
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[11px] font-medium",
        STATUS_TONE[status],
      )}
    >
      {t(`feedback.status.${status}`)}
    </span>
  );
}

function useRelativeDate() {
  const { i18n } = useTranslation();
  return (iso: string) =>
    new Intl.DateTimeFormat(i18n.language, { dateStyle: "medium" }).format(new Date(iso));
}

function FeedbackForm({
  kind,
  onSent,
}: {
  kind: FeedbackKind;
  onSent: (feedback: FeedbackDTO) => void;
}) {
  const { t } = useTranslation();
  const [title, setTitle] = useState("");
  const [details, setDetails] = useState("");
  const [attach, setAttach] = useState(true);
  const [preview, setPreview] = useState<Diagnostics | null>(null);
  const [showPreview, setShowPreview] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const problem = kind === "problem";

  useEffect(() => {
    if (problem) void collectDiagnostics().then(setPreview);
  }, [problem]);

  const titleOk = title.trim().length >= FEEDBACK_LIMITS.TITLE_MIN;
  const ready = titleOk && (!problem || details.trim().length > 0) && !sending;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!ready) return;
    setSending(true);
    setError(null);
    try {
      const diagnostics = problem && attach ? await collectDiagnostics() : undefined;
      const { feedback } = await api.createFeedback({
        kind,
        title: title.trim(),
        details: details.trim(),
        ...(diagnostics ? { diagnostics } : {}),
      });
      setTitle("");
      setDetails("");
      useToastStore
        .getState()
        .push(t(problem ? "feedback.report.sent" : "feedback.ideas.sent"), "success");
      onSent(feedback);
    } catch (cause) {
      setError(getUserFacingErrorMessage(cause));
    } finally {
      setSending(false);
    }
  };

  return (
    <form
      onSubmit={(event) => void submit(event)}
      className="flex flex-col gap-3 rounded-xl border border-border-subtle bg-bg-raised p-4"
    >
      <label className="flex flex-col gap-1.5">
        <span className="text-xs font-medium text-content-muted">
          {t(problem ? "feedback.report.titleLabel" : "feedback.ideas.titleLabel")}
        </span>
        <input
          value={title}
          maxLength={FEEDBACK_LIMITS.TITLE_MAX}
          onChange={(event) => setTitle(event.target.value)}
          placeholder={t(
            problem ? "feedback.report.titlePlaceholder" : "feedback.ideas.titlePlaceholder",
          )}
          className={fieldClass}
        />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="text-xs font-medium text-content-muted">
          {t(problem ? "feedback.report.detailsLabel" : "feedback.ideas.detailsLabel")}
        </span>
        <textarea
          rows={problem ? 6 : 4}
          value={details}
          maxLength={FEEDBACK_LIMITS.DETAILS_MAX}
          onChange={(event) => setDetails(event.target.value)}
          placeholder={t(
            problem ? "feedback.report.detailsPlaceholder" : "feedback.ideas.detailsPlaceholder",
          )}
          className={textareaClass}
        />
      </label>
      {problem && (
        <div className="rounded-lg bg-bg px-3 py-2.5">
          <label className="flex cursor-pointer items-start gap-2.5">
            <input
              type="checkbox"
              checked={attach}
              onChange={(event) => setAttach(event.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[rgb(var(--color-brand))]"
            />
            <span className="flex flex-col gap-0.5">
              <span className="text-[13px] font-medium text-content">
                {t("feedback.report.attach")}
              </span>
              <span className="text-xs text-content-faint">{t("feedback.report.attachHint")}</span>
            </span>
          </label>
          {preview && (
            <button
              type="button"
              onClick={() => setShowPreview((open) => !open)}
              className="mt-1.5 pl-[26px] text-xs font-medium text-brand hover:underline"
            >
              {t(showPreview ? "feedback.report.hideDetails" : "feedback.report.showDetails")}
            </button>
          )}
          {preview && showPreview && (
            <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 pl-[26px] text-xs">
              {Object.entries(preview).map(([key, value]) => (
                <div key={key} className="contents">
                  <dt className="text-content-faint">{key}</dt>
                  <dd className="truncate font-mono text-content-muted">{String(value)}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="text-xs text-danger-fg">
          {error}
        </p>
      )}
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-content-faint">
          {t(problem ? "feedback.report.whoReads" : "feedback.ideas.whoReads")}
        </p>
        <Button type="submit" size="sm" disabled={!ready} loading={sending}>
          <Icon name="send" size={14} />
          {t(problem ? "feedback.report.send" : "feedback.ideas.send")}
        </Button>
      </div>
    </form>
  );
}

function VoteButton({
  item,
  onChange,
}: {
  item: FeedbackDTO;
  onChange: (next: FeedbackDTO) => void;
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const toggle = async () => {
    setBusy(true);
    // Shown at once; put back if the server says no.
    onChange({
      ...item,
      hasVoted: !item.hasVoted,
      voteCount: item.voteCount + (item.hasVoted ? -1 : 1),
    });
    try {
      const { feedback } = await api.setFeedbackVote(item.id, !item.hasVoted);
      onChange(feedback);
    } catch (cause) {
      onChange(item);
      useToastStore.getState().push(getUserFacingErrorMessage(cause), "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => void toggle()}
      aria-pressed={item.hasVoted}
      title={t(item.hasVoted ? "feedback.ideas.unvote" : "feedback.ideas.vote")}
      className={cn(
        "flex w-12 shrink-0 flex-col items-center justify-center gap-0.5 rounded-lg border py-1.5 transition-all duration-150 active:scale-95",
        "focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/60",
        item.hasVoted
          ? "border-brand/40 bg-brand/[0.12] text-brand"
          : "border-border-subtle bg-bg text-content-muted hover:border-border hover:text-content",
      )}
    >
      <Icon name="arrowUp" size={14} />
      <span className="text-[13px] font-semibold tabular-nums">{item.voteCount}</span>
    </button>
  );
}

function FeedbackCard({
  item,
  onChange,
  onDelete,
  showVotes,
  children,
}: {
  item: FeedbackDTO;
  onChange?: (next: FeedbackDTO) => void;
  onDelete?: (item: FeedbackDTO) => void;
  showVotes?: boolean;
  children?: React.ReactNode;
}) {
  const { t } = useTranslation();
  const date = useRelativeDate();
  const [open, setOpen] = useState(false);
  const long = item.details.length > 220;
  return (
    <li className="flex gap-3 rounded-xl border border-border-subtle bg-bg-raised p-3.5">
      {showVotes && onChange && <VoteButton item={item} onChange={onChange} />}
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          {item.kind === "problem" && (
            <Icon name="alert" size={13} className="text-content-faint" />
          )}
          <p className="min-w-0 flex-1 truncate text-sm font-semibold text-content">{item.title}</p>
          <StatusPill status={item.status} />
        </div>
        {item.details && (
          <p
            className={cn(
              "mt-1 whitespace-pre-wrap break-words text-[13px] leading-relaxed text-content-muted",
              !open && long && "line-clamp-3",
            )}
          >
            {item.details}
          </p>
        )}
        {long && (
          <button
            type="button"
            onClick={() => setOpen((value) => !value)}
            className="mt-0.5 text-xs font-medium text-brand hover:underline"
          >
            {t(open ? "feedback.showLess" : "feedback.showMore")}
          </button>
        )}
        {item.adminNote && (
          <div className="mt-2 rounded-lg border-l-[3px] border-brand/50 bg-brand/[0.06] px-3 py-2">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-brand">
              {t("feedback.adminReply")}
            </p>
            <p className="mt-0.5 whitespace-pre-wrap text-[13px] text-content">{item.adminNote}</p>
          </div>
        )}
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-content-faint">
          <span className="flex items-center gap-1.5">
            <Avatar
              name={item.author?.displayName ?? "?"}
              avatarUrl={item.author?.avatarUrl ?? null}
              size={16}
            />
            {item.mine
              ? t("feedback.you")
              : (item.author?.displayName ?? t("feedback.deletedUser"))}
          </span>
          <span>{date(item.createdAt)}</span>
          {onDelete && (item.mine ? item.status === "new" : true) && (
            <button
              type="button"
              onClick={() => onDelete(item)}
              className="ml-auto flex items-center gap-1 text-content-faint hover:text-danger-fg"
            >
              <Icon name="trash" size={12} />
              {t("feedback.delete")}
            </button>
          )}
        </div>
        {children}
      </div>
    </li>
  );
}

function EmptyState({ icon, text }: { icon: "lightbulb" | "inbox" | "check"; text: string }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border-subtle px-6 py-10 text-center">
      <Icon name={icon} size={22} className="text-content-faint" />
      <p className="max-w-sm text-sm text-content-muted">{text}</p>
    </div>
  );
}

function useDelete(onDeleted: (id: string) => void) {
  const { t } = useTranslation();
  const [target, setTarget] = useState<FeedbackDTO | null>(null);
  const [busy, setBusy] = useState(false);
  const confirm = async () => {
    if (!target) return;
    setBusy(true);
    try {
      await api.deleteFeedback(target.id);
      onDeleted(target.id);
      setTarget(null);
    } catch (cause) {
      useToastStore.getState().push(getUserFacingErrorMessage(cause), "error");
    } finally {
      setBusy(false);
    }
  };
  const dialog = (
    <ConfirmDialog
      open={Boolean(target)}
      title={t("feedback.deleteTitle")}
      description={t("feedback.confirmDelete", { title: target?.title ?? "" })}
      confirmLabel={t("feedback.delete")}
      destructive
      loading={busy}
      onConfirm={() => void confirm()}
      onCancel={() => setTarget(null)}
    />
  );
  return { ask: setTarget, dialog };
}

export function ReportProblemSection() {
  const { t } = useTranslation();
  const setSettingsSection = useUiStore((s) => s.setSettingsSection);
  const [mine, setMine] = useState<FeedbackDTO[] | null>(null);

  const load = useCallback(() => {
    void api
      .listMyFeedback()
      .then(({ items }) => setMine(items.filter((item) => item.kind === "problem")))
      .catch(() => setMine([]));
  }, []);
  useEffect(load, [load]);
  const remove = useDelete((id) =>
    setMine((items) => items?.filter((item) => item.id !== id) ?? null),
  );

  return (
    <>
      <SettingsSection
        title={t("settings.nav.reportProblem")}
        description={t("feedback.report.description")}
        bare
      >
        <FeedbackForm
          kind="problem"
          onSent={(item) => setMine((items) => [item, ...(items ?? [])])}
        />
        <SettingsCard>
          <SectionNavLink
            label={t("settings.nav.diagnostics", { defaultValue: "Diagnostics" })}
            description={t("feedback.report.diagnosticsHint")}
            onClick={() => setSettingsSection("management.diagnostics")}
          />
        </SettingsCard>
      </SettingsSection>
      {remove.dialog}
      {mine && mine.length > 0 && (
        <SettingsSection title={t("feedback.report.mine")} bare>
          <ul className="flex flex-col gap-2">
            {mine.map((item) => (
              <FeedbackCard key={item.id} item={item} onDelete={remove.ask} />
            ))}
          </ul>
        </SettingsSection>
      )}
    </>
  );
}

export function FeatureRequestsSection() {
  const { t } = useTranslation();
  const [query, setQuery] = useState<ListIdeasQuery>({ filter: "open", sort: "top" });
  const [items, setItems] = useState<FeedbackDTO[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [composing, setComposing] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    api
      .listFeedbackIdeas(query)
      .then(({ items: next }) => {
        if (!cancelled) setItems(next);
      })
      .catch((cause) => {
        if (!cancelled) setError(getUserFacingErrorMessage(cause));
      });
    return () => {
      cancelled = true;
    };
  }, [query]);

  const replace = (next: FeedbackDTO) =>
    setItems((list) => list?.map((item) => (item.id === next.id ? next : item)) ?? null);
  const remove = useDelete((id) =>
    setItems((list) => list?.filter((item) => item.id !== id) ?? null),
  );

  return (
    <SettingsSection
      title={t("settings.nav.featureRequests")}
      description={t("feedback.ideas.description")}
      bare
      action={
        !composing && (
          <Button size="sm" onClick={() => setComposing(true)}>
            <Icon name="lightbulb" size={14} />
            {t("feedback.ideas.new")}
          </Button>
        )
      }
    >
      {remove.dialog}
      {composing && (
        <FeedbackForm
          kind="idea"
          onSent={(item) => {
            setComposing(false);
            if (query.filter === "open" || query.filter === "all") {
              setItems((list) => [item, ...(list ?? [])]);
            }
          }}
        />
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SegmentedControl
          label={t("feedback.ideas.filterLabel")}
          value={query.filter}
          options={[
            { value: "open", label: t("feedback.ideas.filters.open") },
            { value: "done", label: t("feedback.ideas.filters.done") },
            { value: "declined", label: t("feedback.ideas.filters.declined") },
          ]}
          onChange={(filter) =>
            setQuery((q) => ({ ...q, filter: filter as ListIdeasQuery["filter"] }))
          }
        />
        <SegmentedControl
          label={t("feedback.ideas.sortLabel")}
          value={query.sort}
          options={[
            { value: "top", label: t("feedback.ideas.sort.top") },
            { value: "new", label: t("feedback.ideas.sort.new") },
          ]}
          onChange={(sort) => setQuery((q) => ({ ...q, sort: sort as ListIdeasQuery["sort"] }))}
        />
      </div>
      {error && (
        <p role="alert" className="text-sm text-danger-fg">
          {error}
        </p>
      )}
      {items && items.length === 0 && !error && (
        <EmptyState
          icon="lightbulb"
          text={t(query.filter === "open" ? "feedback.ideas.emptyOpen" : "feedback.ideas.empty")}
        />
      )}
      {items && items.length > 0 && (
        <ul className="flex flex-col gap-2">
          {items.map((item) => (
            <FeedbackCard
              key={item.id}
              item={item}
              showVotes
              onChange={replace}
              onDelete={item.mine ? remove.ask : undefined}
            />
          ))}
        </ul>
      )}
    </SettingsSection>
  );
}

function TriageControls({
  item,
  onChange,
}: {
  item: FeedbackDTO;
  onChange: (next: FeedbackDTO) => void;
}) {
  const { t } = useTranslation();
  const [note, setNote] = useState(item.adminNote ?? "");
  const [saving, setSaving] = useState(false);
  const [showDiagnostics, setShowDiagnostics] = useState(false);

  const save = async (patch: { status?: FeedbackStatus; adminNote?: string | null }) => {
    setSaving(true);
    try {
      const { feedback } = await api.updateFeedback(item.id, patch);
      onChange(feedback);
    } catch (cause) {
      useToastStore.getState().push(getUserFacingErrorMessage(cause), "error");
    } finally {
      setSaving(false);
    }
  };

  const noteChanged = note.trim() !== (item.adminNote ?? "");
  return (
    <div className="mt-3 flex flex-col gap-2 border-t border-border-subtle pt-3">
      <div className="flex flex-wrap items-center gap-2">
        <select
          value={item.status}
          disabled={saving}
          aria-label={t("feedback.inbox.status")}
          onChange={(event) => void save({ status: event.target.value as FeedbackStatus })}
          className={cn(selectFieldClass, "h-8 py-1 text-[13px]")}
        >
          {FEEDBACK_STATUSES.map((status) => (
            <option key={status} value={status}>
              {t(`feedback.status.${status}`)}
            </option>
          ))}
        </select>
        {item.diagnostics && (
          <button
            type="button"
            onClick={() => setShowDiagnostics((open) => !open)}
            className="text-xs font-medium text-brand hover:underline"
          >
            {t(showDiagnostics ? "feedback.report.hideDetails" : "feedback.report.showDetails")}
          </button>
        )}
      </div>
      {showDiagnostics && item.diagnostics && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-lg bg-bg px-3 py-2 text-xs">
          {Object.entries(item.diagnostics).map(([key, value]) => (
            <div key={key} className="contents">
              <dt className="text-content-faint">{key}</dt>
              <dd className="truncate font-mono text-content-muted">{String(value)}</dd>
            </div>
          ))}
        </dl>
      )}
      <div className="flex items-start gap-2">
        <textarea
          rows={2}
          value={note}
          maxLength={FEEDBACK_LIMITS.ADMIN_NOTE_MAX}
          onChange={(event) => setNote(event.target.value)}
          placeholder={t("feedback.inbox.notePlaceholder")}
          className={cn(textareaClass, "min-h-[2.75rem] flex-1 py-2 text-[13px]")}
        />
        <Button
          size="sm"
          variant="subtle"
          disabled={!noteChanged || saving}
          onClick={() => void save({ adminNote: note.trim() || null })}
        >
          {t("feedback.inbox.reply")}
        </Button>
      </div>
    </div>
  );
}

export function FeedbackInboxSection() {
  const { t } = useTranslation();
  const [kind, setKind] = useState<FeedbackKind | "all">("all");
  const [status, setStatus] = useState<FeedbackStatus | "all">("new");
  const [items, setItems] = useState<FeedbackDTO[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    api
      .listFeedbackInbox({
        ...(kind !== "all" ? { kind } : {}),
        ...(status !== "all" ? { status } : {}),
      })
      .then(({ items: next }) => {
        if (!cancelled) setItems(next);
      })
      .catch((cause) => {
        if (!cancelled) setError(getUserFacingErrorMessage(cause));
      });
    return () => {
      cancelled = true;
    };
  }, [kind, status]);

  const replace = (next: FeedbackDTO) =>
    setItems((list) => {
      if (!list) return list;
      // Leaves the list once it no longer matches the status being looked at.
      if (status !== "all" && next.status !== status) return list.filter((it) => it.id !== next.id);
      return list.map((item) => (item.id === next.id ? next : item));
    });
  const remove = useDelete((id) =>
    setItems((list) => list?.filter((item) => item.id !== id) ?? null),
  );

  return (
    <SettingsSection
      title={t("settings.nav.feedbackInbox")}
      description={t("feedback.inbox.description")}
      bare
    >
      {remove.dialog}
      <div className="flex flex-wrap items-center gap-2">
        <SegmentedControl
          label={t("feedback.inbox.kind")}
          value={kind}
          options={[
            { value: "all", label: t("feedback.inbox.kinds.all") },
            { value: "problem", label: t("feedback.inbox.kinds.problem") },
            { value: "idea", label: t("feedback.inbox.kinds.idea") },
          ]}
          onChange={(value) => setKind(value as FeedbackKind | "all")}
        />
        <select
          value={status}
          aria-label={t("feedback.inbox.status")}
          onChange={(event) => setStatus(event.target.value as FeedbackStatus | "all")}
          className={cn(selectFieldClass, "h-8 py-1 text-[13px]")}
        >
          <option value="all">{t("feedback.inbox.allStatuses")}</option>
          {FEEDBACK_STATUSES.map((value) => (
            <option key={value} value={value}>
              {t(`feedback.status.${value}`)}
            </option>
          ))}
        </select>
      </div>
      {error && (
        <p role="alert" className="text-sm text-danger-fg">
          {error}
        </p>
      )}
      {items && items.length === 0 && !error && (
        <EmptyState icon="check" text={t("feedback.inbox.empty")} />
      )}
      {items && items.length > 0 && (
        <ul className="flex flex-col gap-2">
          {items.map((item) => (
            <FeedbackCard key={item.id} item={item} onDelete={remove.ask}>
              <TriageControls item={item} onChange={replace} />
            </FeedbackCard>
          ))}
        </ul>
      )}
    </SettingsSection>
  );
}
