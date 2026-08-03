import {
  type AuditEventDTO,
  auditDateGroup,
  type FormattedAuditEvent,
  formatAuditEvent,
} from "@orrbit/shared";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../lib/api.js";
import { useChatStore } from "../../store/chat.js";
import { Avatar } from "../ui/Avatar.js";
import { Button } from "../ui/Button.js";
import { Icon, type IconName } from "../ui/Icons.js";
import { Spinner } from "../ui/Spinner.js";

const CATEGORY_ICONS: Record<FormattedAuditEvent["category"], IconName> = {
  workspace: "settings",
  channel: "hash",
  member: "user",
  invite: "team",
  role: "lock",
  other: "activity",
};

function formatTimestamp(iso: string): string {
  return new Date(iso).toLocaleString([], {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function AuditEventRow({ event }: { event: AuditEventDTO }) {
  const { t } = useTranslation();
  const getMemberDisplayName = useChatStore((s) => s.getMemberDisplayName);
  const actorName =
    event.actorDisplayName ??
    (event.actorId
      ? getMemberDisplayName(event.actorId, t("audit.unknownActor"))
      : t("audit.unknownActor"));
  const formatted = formatAuditEvent({
    action: event.action,
    actorName,
    metadata: event.metadata,
    targetType: event.targetType,
  });

  return (
    <div className="flex gap-3 border-b border-border px-4 py-3 last:border-b-0">
      <div className="flex w-8 shrink-0 justify-center pt-0.5">
        {event.actorAvatarUrl || actorName ? (
          <Avatar name={actorName} avatarUrl={event.actorAvatarUrl} size={32} />
        ) : (
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-bg-hover text-content-muted">
            <Icon name={CATEGORY_ICONS[formatted.category]} size={14} />
          </span>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <p className="text-sm font-medium text-content">{t(formatted.titleKey)}</p>
          <time className="shrink-0 text-xs text-content-faint">
            {formatTimestamp(event.createdAt)}
          </time>
        </div>
        <p className="mt-0.5 text-sm text-content-muted">
          {t(formatted.descriptionKey, formatted.descriptionParams)}
        </p>
        {import.meta.env.DEV && (
          <p className="mt-1 font-mono text-[10px] text-content-faint">{event.action}</p>
        )}
      </div>
    </div>
  );
}

export function AuditLogSection() {
  const { t } = useTranslation();
  const workspaceId = useChatStore((s) => s.activeWorkspaceId);
  const [events, setEvents] = useState<AuditEventDTO[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);

  useEffect(() => {
    if (!workspaceId) return;
    setLoading(true);
    setError(null);
    void api
      .getWorkspaceActivity(workspaceId, { limit: 30 })
      .then((page) => {
        setEvents(page.events);
        setNextCursor(page.nextCursor);
      })
      .catch((err) => {
        setEvents([]);
        setError(err instanceof Error ? err.message : t("common.error"));
      })
      .finally(() => setLoading(false));
  }, [workspaceId, t]);

  const grouped = useMemo(() => {
    const groups: Array<{ key: "today" | "yesterday" | "earlier"; events: AuditEventDTO[] }> = [];
    for (const event of events) {
      const key = auditDateGroup(new Date(event.createdAt));
      const last = groups.at(-1);
      if (last?.key === key) {
        last.events.push(event);
      } else {
        groups.push({ key, events: [event] });
      }
    }
    return groups;
  }, [events]);

  const loadMore = async () => {
    if (!workspaceId || !nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const page = await api.getWorkspaceActivity(workspaceId, {
        limit: 30,
        cursor: nextCursor,
      });
      setEvents((current) => [...current, ...page.events]);
      setNextCursor(page.nextCursor);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("common.error"));
    } finally {
      setLoadingMore(false);
    }
  };

  const groupLabel = (key: "today" | "yesterday" | "earlier") => {
    if (key === "today") return t("audit.today");
    if (key === "yesterday") return t("audit.yesterday");
    return t("audit.earlier");
  };

  return (
    <div className="mx-auto w-full max-w-3xl space-y-4">
      <div>
        <h3 className="text-base font-semibold text-content">{t("workspaceSettings.auditLog")}</h3>
        <p className="mt-1 text-sm text-content-muted">{t("workspaceSettings.auditDescription")}</p>
      </div>

      {loading ? (
        <div className="flex justify-center py-8">
          <Spinner />
        </div>
      ) : error ? (
        <p className="text-sm text-danger">{error}</p>
      ) : events.length === 0 ? (
        <p className="rounded-lg border border-border bg-bg-panel px-4 py-6 text-sm text-content-muted">
          {t("workspaceSettings.auditEmpty")}
        </p>
      ) : (
        <div className="space-y-4">
          {grouped.map((group) => (
            <div key={group.key}>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-content-faint">
                {groupLabel(group.key)}
              </p>
              <div className="overflow-hidden rounded-lg border border-border bg-bg-panel">
                {group.events.map((event) => (
                  <AuditEventRow key={event.id} event={event} />
                ))}
              </div>
            </div>
          ))}
          {nextCursor && (
            <div className="flex justify-center">
              <Button
                variant="ghost"
                size="sm"
                loading={loadingMore}
                onClick={() => void loadMore()}
              >
                {t("audit.loadMore")}
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
