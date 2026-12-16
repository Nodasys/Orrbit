import {
  type ComponentStatus,
  type DayStatus,
  type IncidentLifecycle,
  type MaintenanceLifecycle,
  type OverallStatus,
  type PublicStatusDTO,
  SOCKET_EVENTS,
  STATUS_CAPABILITY_LABEL_KEYS,
  type StatusIpv6DTO,
} from "@orrbit/shared";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "../../lib/cn.js";
import { socketManager } from "../../lib/socket.js";
import { useConnectionStore } from "../../store/connection.js";
import { useUiStore } from "../../store/ui.js";
import { Button } from "../ui/Button.js";
import { Spinner } from "../ui/Spinner.js";
import { StatusHistoryStrip } from "./StatusHistoryStrip.js";
import { StatusManagementPanel } from "./StatusManagementPanel.js";
import { createStatusProvider } from "./status-provider.js";

const HISTORY_PERIODS = [7, 30, 90] as const;
const REFRESH_MS = 90_000;

const OVERALL_ICON: Record<OverallStatus, string> = {
  operational: "✓",
  minor_disruption: "!",
  partial_outage: "!",
  major_outage: "✕",
  maintenance: "⚙",
  unknown: "?",
};

const OVERALL_TONE: Record<OverallStatus, string> = {
  operational: "border-success/30 bg-success/10 text-success",
  minor_disruption: "border-amber-500/40 bg-amber-500/10 text-amber-300",
  partial_outage: "border-danger/40 bg-danger/10 text-danger",
  major_outage: "border-danger/50 bg-danger/15 text-danger",
  maintenance: "border-brand/40 bg-brand-muted/50 text-content",
  unknown: "border-border bg-bg-raised text-content-muted",
};

const COMPONENT_BADGE: Record<ComponentStatus, string> = {
  operational: "border-success/30 bg-success/10 text-success",
  delayed: "border-amber-500/40 bg-amber-500/10 text-amber-300",
  degraded: "border-amber-500/40 bg-amber-500/10 text-amber-300",
  partially_unavailable: "border-danger/40 bg-danger/10 text-danger",
  unavailable: "border-danger/50 bg-danger/15 text-danger",
  under_maintenance: "border-brand/40 bg-brand-muted/40 text-content",
  unknown: "border-border bg-bg-raised text-content-muted",
};

function formatUpdatedAt(iso: string, locale: string): string {
  try {
    return new Intl.DateTimeFormat(locale, {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function StatusBadge({ label, className }: { label: string; className: string }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded border px-2 py-0.5 text-[11px] font-medium",
        className,
      )}
    >
      {label}
    </span>
  );
}

function IncidentCard({ incident }: { incident: PublicStatusDTO["activeIncidents"][number] }) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(incident.lifecycle !== "resolved");

  return (
    <div className="rounded-md border border-border bg-bg px-3 py-3">
      <button
        type="button"
        className="flex w-full items-start justify-between gap-3 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/60"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <div className="min-w-0">
          <p className="text-sm font-medium text-content">{incident.title}</p>
          <p className="mt-0.5 text-xs text-content-faint">
            {formatUpdatedAt(incident.startedAt, i18n.language)}
            {incident.affectedCapabilities.length > 0 ? (
              <span>
                {" · "}
                {incident.affectedCapabilities
                  .map((id) => t(STATUS_CAPABILITY_LABEL_KEYS[id]))
                  .join(", ")}
              </span>
            ) : null}
          </p>
        </div>
        <StatusBadge
          label={t(`status.lifecycle.incident.${incident.lifecycle as IncidentLifecycle}`)}
          className={
            incident.lifecycle === "resolved"
              ? "border-success/30 bg-success/10 text-success"
              : "border-amber-500/40 bg-amber-500/10 text-amber-300"
          }
        />
      </button>
      {open && incident.updates.length > 0 && (
        <ol className="mt-3 space-y-2 border-t border-border pt-3">
          {incident.updates.map((update) => (
            <li key={update.id} className="text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge
                  label={t(`status.lifecycle.incident.${update.lifecycle as IncidentLifecycle}`)}
                  className="border-border bg-bg-raised text-content-muted"
                />
                <span className="text-[11px] text-content-faint">
                  {formatUpdatedAt(update.createdAt, i18n.language)}
                </span>
              </div>
              <p className="mt-1 text-content-muted [overflow-wrap:anywhere]">{update.body}</p>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function Ipv6Card({ ipv6 }: { ipv6: StatusIpv6DTO }) {
  const { t, i18n } = useTranslation();
  const facts = [
    ipv6.availabilityPercent === null
      ? null
      : t("status.ipv6.availability", {
          percent: ipv6.availabilityPercent.toLocaleString(i18n.language),
        }),
    ipv6.recoveries > 0 ? t("status.ipv6.recoveries", { count: ipv6.recoveries }) : null,
    ipv6.lastFailureAt
      ? t("status.ipv6.lastFailure", { time: formatUpdatedAt(ipv6.lastFailureAt, i18n.language) })
      : null,
  ].filter(Boolean);

  return (
    <section className="flex flex-col gap-3">
      <h3 className="text-sm font-semibold text-content">{t("status.ipv6.title")}</h3>
      <div className="flex flex-col gap-2 rounded-lg border border-border bg-bg-panel px-4 py-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="text-sm font-medium text-content">{t("status.ipv6.label")}</p>
          <p className="mt-0.5 text-xs text-content-muted">{t(`status.ipv6.${ipv6.status}`)}</p>
          {facts.length > 0 ? (
            <p className="mt-2 text-xs text-content-muted">{facts.join(" · ")}</p>
          ) : null}
          <p className="mt-1 text-xs text-content-faint">
            {t("status.ipv6.checked", { time: formatUpdatedAt(ipv6.checkedAt, i18n.language) })}
          </p>
        </div>
        <StatusBadge
          label={t(`status.component.${ipv6.status}`)}
          className={COMPONENT_BADGE[ipv6.status]}
        />
      </div>
    </section>
  );
}

function componentExplanation(
  t: (key: string) => string,
  status: ComponentStatus,
  message: string | null,
): string | null {
  if (message) return message;
  if (status === "delayed") return t("status.messages.delayed");
  if (status === "degraded") return t("status.messages.degraded");
  if (status === "unavailable" || status === "partially_unavailable") {
    return t("status.messages.unavailable");
  }
  return null;
}

export function SystemStatusView() {
  const { t, i18n } = useTranslation();
  const phase = useConnectionStore((s) => s.phase);
  const retryNow = useConnectionStore((s) => s.retryNow);
  const manualRecoveryInFlight = useConnectionStore((s) => s.manualRecoveryInFlight);
  const setSettingsSection = useUiStore((s) => s.setSettingsSection);

  const [days, setDays] = useState<number>(30);
  const [data, setData] = useState<PublicStatusDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [stale, setStale] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dataRef = useRef(data);
  dataRef.current = data;

  const provider = useMemo(() => createStatusProvider(), []);

  const localDisconnected = phase === "disconnected" || phase === "offline" || phase === "failed";
  const deviceOffline = typeof navigator !== "undefined" && navigator.onLine === false;

  const load = useCallback(
    async (historyDays: number, opts?: { soft?: boolean }) => {
      if (deviceOffline && dataRef.current) {
        setStale(true);
        return;
      }
      const soft = Boolean(opts?.soft);
      if (soft) setRefreshing(true);
      else setLoading(true);
      try {
        const next = await provider.getPublicStatus(historyDays);
        setData(next);
        setStale(false);
        setError(null);
      } catch {
        if (soft && dataRef.current) {
          setStale(true);
        } else if (!dataRef.current) {
          setError(t("status.loadError"));
        } else {
          setStale(true);
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [deviceOffline, provider, t],
  );

  useEffect(() => {
    void load(days);
  }, [days, load]);

  useEffect(() => {
    if (deviceOffline || localDisconnected) return;
    const id = window.setInterval(() => {
      void load(days, { soft: true });
    }, REFRESH_MS);
    return () => window.clearInterval(id);
  }, [days, deviceOffline, load, localDisconnected]);

  // Realtime: refetch authoritative status on status.updated (no second websocket).
  useEffect(() => {
    return socketManager.bindSocket("system-status", (socket, generation) => {
      const onUpdated = () => {
        if (generation !== socketManager.currentGeneration) return;
        void load(days, { soft: true });
      };
      socket.on(SOCKET_EVENTS.STATUS_UPDATED, onUpdated);
      return () => {
        socket.off(SOCKET_EVENTS.STATUS_UPDATED, onUpdated);
      };
    });
  }, [days, load]);

  // After reconnect, pull authoritative status.
  useEffect(() => {
    if (phase === "connected") {
      void load(days, { soft: true });
    }
  }, [phase, days, load]);

  useEffect(() => {
    const onOnline = () => void load(days, { soft: true });
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [days, load]);

  const overall = data?.overallStatus ?? "unknown";
  const titleKey = `status.overall.${overall}`;
  const title = t(titleKey);
  const description = data ? t(data.overallMessageKey) : null;
  const showDescription = Boolean(description && description !== title);
  const historyHasData = Boolean(data?.history.some((d) => d.hasMonitoringCoverage));

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="text-base font-semibold text-content">
          {t("settings.nav.systemStatus", { defaultValue: "System status" })}
        </h2>
        <p className="mt-1 text-sm text-content-muted">
          {data
            ? t(data.context.labelKey, {
                defaultValue: data.context.instanceName ?? "Orrbit",
              })
            : t("status.context.loading")}
          {data?.context.instanceName ? (
            <span className="text-content-faint"> · {data.context.instanceName}</span>
          ) : null}
        </p>
      </div>

      {(localDisconnected || deviceOffline) && (
        <div
          className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-3 text-sm"
          role="status"
        >
          <p className="text-content">{t("status.local.unreachable")}</p>
          <p className="mt-1 text-xs text-content-muted">{t("status.local.notGlobal")}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="subtle"
              disabled={manualRecoveryInFlight || deviceOffline}
              onClick={() => void retryNow()}
            >
              {manualRecoveryInFlight ? t("connection.retrying") : t("common.retry")}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setSettingsSection("management.diagnostics")}
            >
              {t("status.local.openDiagnostics")}
            </Button>
          </div>
        </div>
      )}

      {loading && !data ? (
        <div className="flex justify-center py-12">
          <Spinner />
        </div>
      ) : error && !data ? (
        <div className="rounded-md border border-danger/30 bg-danger/5 px-3 py-4 text-sm text-danger">
          <p>{error}</p>
          <Button size="sm" className="mt-3" variant="subtle" onClick={() => void load(days)}>
            {t("common.retry")}
          </Button>
        </div>
      ) : data ? (
        <>
          <section
            className={cn("rounded-lg border px-4 py-4", OVERALL_TONE[overall])}
            aria-live="polite"
            aria-atomic="true"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex min-w-0 items-start gap-3">
                <span
                  aria-hidden
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-current/20 bg-bg/40 text-lg font-semibold"
                >
                  {OVERALL_ICON[overall]}
                </span>
                <div className="min-w-0">
                  <h3 className="text-base font-semibold text-content">{title}</h3>
                  {showDescription ? (
                    <p className="mt-1 text-sm text-content-muted">{description}</p>
                  ) : null}
                  <p className="mt-2 text-xs text-content-faint">
                    {t("status.lastUpdated", {
                      time: formatUpdatedAt(data.updatedAt, i18n.language),
                    })}
                    {stale || deviceOffline ? ` · ${t("status.stale")}` : null}
                    {refreshing ? ` · ${t("status.refreshing")}` : null}
                  </p>
                </div>
              </div>
              <Button
                size="sm"
                variant="subtle"
                loading={refreshing}
                disabled={deviceOffline}
                onClick={() => void load(days, { soft: true })}
              >
                {t("status.refresh")}
              </Button>
            </div>
          </section>

          <section className="flex flex-col gap-3">
            <h3 className="text-sm font-semibold text-content">{t("status.capabilitiesTitle")}</h3>
            <ul className="overflow-hidden rounded-lg border border-border bg-bg-panel">
              {data.components.map((component, index) => {
                const explanation = componentExplanation(t, component.status, component.message);
                return (
                  <li
                    key={component.id}
                    className={cn(
                      "flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-start sm:justify-between",
                      index > 0 && "border-t border-border",
                    )}
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-content">
                        {t(STATUS_CAPABILITY_LABEL_KEYS[component.id])}
                      </p>
                      {explanation ? (
                        <p className="mt-0.5 text-xs text-content-muted [overflow-wrap:anywhere]">
                          {explanation}
                        </p>
                      ) : null}
                    </div>
                    <StatusBadge
                      label={t(`status.component.${component.status as ComponentStatus}`)}
                      className={COMPONENT_BADGE[component.status]}
                    />
                  </li>
                );
              })}
            </ul>
          </section>

          {data.ipv6 ? <Ipv6Card ipv6={data.ipv6} /> : null}

          {data.scheduledMaintenance.length > 0 && (
            <section className="flex flex-col gap-3">
              <h3 className="text-sm font-semibold text-content">{t("status.maintenanceTitle")}</h3>
              <ul className="flex flex-col gap-2">
                {data.scheduledMaintenance.map((item) => (
                  <li
                    key={item.id}
                    className="rounded-md border border-brand/30 bg-brand-muted/30 px-3 py-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <p className="text-sm font-medium text-content">{item.title}</p>
                      <StatusBadge
                        label={t(
                          `status.lifecycle.maintenance.${item.lifecycle as MaintenanceLifecycle}`,
                        )}
                        className="border-brand/40 bg-bg/40 text-content"
                      />
                    </div>
                    {item.body ? (
                      <p className="mt-1 text-sm text-content-muted [overflow-wrap:anywhere]">
                        {item.body}
                      </p>
                    ) : null}
                    <p className="mt-2 text-xs text-content-faint">
                      {formatUpdatedAt(item.plannedStartAt, i18n.language)}
                      {item.plannedEndAt
                        ? ` → ${formatUpdatedAt(item.plannedEndAt, i18n.language)}`
                        : null}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="flex flex-col gap-3">
            <h3 className="text-sm font-semibold text-content">{t("status.incidentsTitle")}</h3>
            {data.activeIncidents.length === 0 ? (
              <p className="text-sm text-content-muted">{t("status.incidentsEmpty")}</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {data.activeIncidents.map((incident) => (
                  <li key={incident.id}>
                    <IncidentCard incident={incident} />
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-content">{t("status.historyTitle")}</h3>
              <div className="flex gap-1 rounded-md border border-border bg-bg-panel p-0.5">
                {HISTORY_PERIODS.map((period) => (
                  <button
                    key={period}
                    type="button"
                    onClick={() => setDays(period)}
                    className={cn(
                      "rounded px-2.5 py-1 text-xs font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/60",
                      days === period
                        ? "bg-bg-hover text-content"
                        : "text-content-muted hover:text-content",
                    )}
                  >
                    {t(`status.history.days${period}`)}
                  </button>
                ))}
              </div>
            </div>
            {historyHasData ? (
              <>
                <StatusHistoryStrip days={data.history} ariaLabel={t("status.history.ariaLabel")} />
                {data.uptimePercent != null ? (
                  <p className="text-xs text-content-faint">
                    {t("status.history.uptime", { percent: data.uptimePercent })}
                  </p>
                ) : null}
                <div className="flex flex-wrap gap-3 text-[11px] text-content-faint">
                  {(
                    [
                      "operational",
                      "minor",
                      "partial",
                      "major",
                      "maintenance",
                      "no_data",
                    ] as DayStatus[]
                  ).map((key) => (
                    <span key={key} className="inline-flex items-center gap-1.5">
                      <span
                        className={cn(
                          "h-2.5 w-2.5 rounded-sm",
                          key === "operational" && "bg-success",
                          key === "minor" && "bg-amber-500",
                          key === "partial" && "bg-danger/50",
                          key === "major" && "bg-danger",
                          key === "maintenance" && "bg-brand",
                          key === "no_data" && "border border-border bg-bg-raised",
                        )}
                      />
                      {t(`status.day.${key}`)}
                    </span>
                  ))}
                </div>
              </>
            ) : (
              <p className="text-sm text-content-muted">{t("status.history.none")}</p>
            )}
          </section>

          <StatusManagementPanel data={data} onChanged={() => void load(days, { soft: true })} />
        </>
      ) : null}
    </div>
  );
}
