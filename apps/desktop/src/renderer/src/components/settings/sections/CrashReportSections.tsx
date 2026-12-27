import type {
  DesktopCrashGroupDTO,
  DesktopHealthSummaryDTO,
  DesktopVersionHealthDTO,
} from "@orrbit/shared";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type {
  CrashReportConsent,
  DesktopHealthStatus,
} from "../../../../../preload/bridge-types.js";
import { api } from "../../../lib/api.js";
import { cn } from "../../../lib/cn.js";
import { getUserFacingErrorMessage } from "../../../lib/user-facing-error.js";
import { useToastStore } from "../../../store/toast.js";
import { Button } from "../../ui/Button.js";
import { Icon } from "../../ui/Icons.js";
import {
  SegmentedControl,
  SettingsCard,
  SettingsRow,
  SettingsSection,
  UnavailableBanner,
} from "../SettingsControls.js";

/** Live crash report state from the main process. */
export function useCrashReportStatus(): DesktopHealthStatus | null {
  const [status, setStatus] = useState<DesktopHealthStatus | null>(null);
  useEffect(() => {
    const bridge = window.orrbit?.crashReports;
    if (!bridge) return;
    let alive = true;
    void bridge
      .get()
      .then((value) => alive && setStatus(value))
      .catch(() => undefined);
    const unsubscribe = bridge.subscribe((value) => alive && setStatus(value));
    return () => {
      alive = false;
      unsubscribe();
    };
  }, []);
  return status;
}

function formatDate(value: string, language: string): string {
  return new Date(value).toLocaleString(language, { dateStyle: "medium", timeStyle: "short" });
}

/* ── Settings → Crash reports (everyone) ─────────────────────────────────── */

export function CrashReportsSection() {
  const { t, i18n } = useTranslation();
  const status = useCrashReportStatus();
  const pushToast = useToastStore((s) => s.push);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const bridge = window.orrbit?.crashReports;

  if (!bridge) {
    return (
      <SettingsSection title={t("crashReports.title")}>
        <UnavailableBanner
          title={t("crashReports.unavailableTitle")}
          reason={t("crashReports.unavailableReason")}
        />
      </SettingsSection>
    );
  }
  if (!status) return null;

  const destination = status.destination ?? t("crashReports.noDestination");
  const run = async (action: () => Promise<DesktopHealthStatus>, done?: string) => {
    setBusy(true);
    try {
      await action();
      if (done) pushToast(done, "success");
    } catch (error) {
      pushToast(getUserFacingErrorMessage(error), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <SettingsSection title={t("crashReports.title")} description={t("crashReports.description")}>
        <SettingsRow label={t("crashReports.consent")} description={t("crashReports.consentHint")}>
          <SegmentedControl
            label={t("crashReports.consent")}
            value={status.consent}
            disabled={busy}
            options={[
              { value: "ask", label: t("crashReports.consentAsk") },
              { value: "always", label: t("crashReports.consentAlways") },
              { value: "never", label: t("crashReports.consentNever") },
            ]}
            onChange={(value) => void run(() => bridge.setConsent(value as CrashReportConsent))}
          />
        </SettingsRow>
        <SettingsRow
          label={t("crashReports.destination")}
          description={t("crashReports.destinationHint")}
        >
          <span className="rounded-md bg-bg px-2 py-1 font-mono text-xs text-content-muted ring-1 ring-inset ring-border-subtle">
            {destination}
          </span>
        </SettingsRow>
        <SettingsRow
          label={t("crashReports.sent")}
          description={
            status.lastSentAt
              ? t("crashReports.lastSent", { date: formatDate(status.lastSentAt, i18n.language) })
              : t("crashReports.neverSent")
          }
        >
          <span className="text-sm tabular-nums text-content-muted">{status.sentCount}</span>
        </SettingsRow>
      </SettingsSection>

      <SettingsSection
        title={t("crashReports.contentTitle")}
        description={t("crashReports.contentDescription")}
      >
        <ul className="settings-block grid gap-2 text-[13px] leading-5 text-content-muted">
          {(["included", "excluded", "dumps", "retention"] as const).map((key) => (
            <li key={key} className="flex gap-2">
              <Icon
                name={key === "excluded" ? "eyeOff" : key === "retention" ? "history" : "info"}
                className="mt-0.5 h-4 w-4 shrink-0 text-content-faint"
              />
              <span>{t(`crashReports.content.${key}`)}</span>
            </li>
          ))}
        </ul>
      </SettingsSection>

      <SettingsSection
        title={t("crashReports.pendingTitle", { count: status.pending.length })}
        description={t("crashReports.pendingDescription")}
        action={
          status.pending.length > 0 ? (
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => void run(() => bridge.discardPending(), t("crashReports.discarded"))}
              >
                {t("crashReports.discard")}
              </Button>
              <Button
                size="sm"
                disabled={busy || !status.destination}
                onClick={() => void run(() => bridge.sendPending(), t("crashReports.sentToast"))}
              >
                {t("crashReports.sendNow")}
              </Button>
            </div>
          ) : undefined
        }
        bare
      >
        {status.pending.length === 0 ? (
          <SettingsCard>
            <p className="px-4 py-3 text-sm text-content-muted">
              {t("crashReports.nothingPending")}
            </p>
          </SettingsCard>
        ) : (
          <SettingsCard>
            {status.pending.map((report) => (
              <div key={report.id} className="border-b border-border-subtle last:border-b-0">
                <button
                  type="button"
                  onClick={() => setOpen(open === report.id ? null : report.id)}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-bg-hover"
                  aria-expanded={open === report.id}
                >
                  <Icon name="activity" className="h-4 w-4 shrink-0 text-warning" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm text-content">
                      {t(`crashReports.kind.${report.kind}`, { defaultValue: report.kind })}
                    </span>
                    <span className="block truncate text-xs text-content-faint">
                      {report.message}
                    </span>
                  </span>
                  <span className="shrink-0 text-xs text-content-faint">
                    {formatDate(report.occurredAt, i18n.language)}
                  </span>
                  <Icon
                    name="chevron"
                    className={cn(
                      "h-4 w-4 shrink-0 text-content-faint",
                      open === report.id && "rotate-90",
                    )}
                  />
                </button>
                {open === report.id && (
                  <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all bg-bg px-4 py-3 font-mono text-[11px] leading-4 text-content-muted">
                    {JSON.stringify(report, null, 2)}
                  </pre>
                )}
              </div>
            ))}
          </SettingsCard>
        )}
      </SettingsSection>
    </>
  );
}

/* ── Banner after a crash, while the choice is "ask" ─────────────────────── */

export function CrashReportPrompt() {
  const { t } = useTranslation();
  const status = useCrashReportStatus();
  const [dismissed, setDismissed] = useState(false);
  const [busy, setBusy] = useState(false);
  const bridge = window.orrbit?.crashReports;
  const fatal = status?.pending.filter((report) => report.kind !== "renderer-error") ?? [];

  if (!bridge || !status || dismissed || status.consent !== "ask" || fatal.length === 0)
    return null;
  if (!status.destination) return null;

  const act = async (action: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await action();
    } catch {
      // The reports stay on this computer; Settings can send them later.
    } finally {
      setBusy(false);
      setDismissed(true);
    }
  };

  return (
    <div
      role="status"
      className="pointer-events-auto fixed bottom-4 right-4 z-50 w-[360px] max-w-[calc(100vw-2rem)] rounded-xl border border-border-subtle bg-bg-raised p-4 shadow-xl"
    >
      <div className="flex gap-3">
        <Icon name="activity" className="mt-0.5 h-5 w-5 shrink-0 text-warning" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-content">{t("crashReports.prompt.title")}</p>
          <p className="mt-1 text-[13px] leading-5 text-content-muted">
            {t("crashReports.prompt.body", { host: status.destination })}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" disabled={busy} onClick={() => void act(() => bridge.sendPending())}>
              {t("crashReports.prompt.send")}
            </Button>
            <Button
              size="sm"
              variant="subtle"
              disabled={busy}
              onClick={() => void act(() => bridge.setConsent("always"))}
            >
              {t("crashReports.prompt.always")}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => void act(() => bridge.discardPending())}
            >
              {t("crashReports.prompt.no")}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ── Management → Application health (publisher administrators) ─────────── */

function percent(value: number, language: string): string {
  return new Intl.NumberFormat(language, { style: "percent", maximumFractionDigits: 1 }).format(
    value,
  );
}

export function DesktopHealthSection() {
  const { t, i18n } = useTranslation();
  const pushToast = useToastStore((s) => s.push);
  const [summary, setSummary] = useState<DesktopHealthSummaryDTO | null>(null);
  const [canManage, setCanManage] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [days, setDays] = useState(14);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [access, next] = await Promise.all([
        api.getDesktopHealthAccess(),
        api.getDesktopHealthSummary(days),
      ]);
      setCanManage(access.canManage);
      setSummary(next);
      setError(null);
    } catch (cause) {
      setError(getUserFacingErrorMessage(cause));
    }
  }, [days]);

  useEffect(() => {
    void load();
  }, [load]);

  const toggleHalt = async (row: DesktopVersionHealthDTO) => {
    const key = `${row.channel}:${row.version}`;
    setBusy(key);
    try {
      await api.setDesktopRolloutHalted(row.channel, row.version, !row.halted);
      pushToast(
        t(row.halted ? "desktopHealth.resumed" : "desktopHealth.halted", { version: row.version }),
        "success",
      );
      await load();
    } catch (cause) {
      pushToast(getUserFacingErrorMessage(cause), "error");
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <SettingsSection
        title={t("desktopHealth.title")}
        description={
          summary
            ? t("desktopHealth.description", {
                count: summary.haltPolicy.minInstallations,
                rate: percent(summary.haltPolicy.crashRate, i18n.language),
              })
            : undefined
        }
        action={
          <SegmentedControl
            label={t("desktopHealth.period")}
            value={String(days)}
            options={[
              { value: "1", label: t("desktopHealth.days", { count: 1 }) },
              { value: "7", label: t("desktopHealth.days", { count: 7 }) },
              { value: "14", label: t("desktopHealth.days", { count: 14 }) },
              { value: "30", label: t("desktopHealth.days", { count: 30 }) },
            ]}
            onChange={(value) => setDays(Number(value))}
          />
        }
        bare
      >
        {error ? (
          <UnavailableBanner title={t("desktopHealth.loadFailed")} reason={error} />
        ) : !summary ? null : summary.versions.length === 0 ? (
          <SettingsCard>
            <p className="px-4 py-3 text-sm text-content-muted">{t("desktopHealth.noData")}</p>
          </SettingsCard>
        ) : (
          <SettingsCard>
            <table className="w-full text-left text-[13px]">
              <thead className="text-xs text-content-faint">
                <tr className="border-b border-border-subtle">
                  <th className="px-4 py-2 font-medium">{t("desktopHealth.version")}</th>
                  <th className="px-2 py-2 font-medium">{t("desktopHealth.installations")}</th>
                  <th className="px-2 py-2 font-medium">{t("desktopHealth.crashed")}</th>
                  <th className="px-2 py-2 font-medium">{t("desktopHealth.rate")}</th>
                  <th className="px-4 py-2 text-right font-medium">{t("desktopHealth.rollout")}</th>
                </tr>
              </thead>
              <tbody>
                {summary.versions.map((row) => {
                  const key = `${row.channel}:${row.version}`;
                  const alarming = row.crashRate >= summary.haltPolicy.crashRate;
                  return (
                    <tr key={key} className="border-b border-border-subtle last:border-b-0">
                      <td className="px-4 py-2.5">
                        <span className="font-medium text-content">{row.version}</span>
                        <span className="ml-2 rounded bg-bg-hover px-1.5 py-0.5 text-[11px] text-content-muted">
                          {t(`desktopHealth.channel.${row.channel}`)}
                        </span>
                      </td>
                      <td className="px-2 py-2.5 tabular-nums text-content-muted">
                        {row.installations}
                      </td>
                      <td className="px-2 py-2.5 tabular-nums text-content-muted">
                        {row.crashedInstallations}
                        <span className="text-content-faint">
                          {" "}
                          · {t("desktopHealth.reports", { count: row.reports })}
                        </span>
                      </td>
                      <td
                        className={cn(
                          "px-2 py-2.5 tabular-nums",
                          alarming ? "text-danger" : "text-content-muted",
                        )}
                      >
                        {percent(row.crashRate, i18n.language)}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <span className="inline-flex items-center gap-2">
                          {row.halted && (
                            <span
                              className="text-xs text-warning"
                              title={formatDate(row.halted.at, i18n.language)}
                            >
                              {t(
                                row.halted.reason === "auto"
                                  ? "desktopHealth.haltedAuto"
                                  : "desktopHealth.haltedManual",
                              )}
                            </span>
                          )}
                          {canManage && (
                            <Button
                              size="sm"
                              variant={row.halted ? "subtle" : "ghost"}
                              disabled={busy === key}
                              onClick={() => void toggleHalt(row)}
                            >
                              {t(row.halted ? "desktopHealth.resume" : "desktopHealth.halt")}
                            </Button>
                          )}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </SettingsCard>
        )}
      </SettingsSection>

      {summary && summary.groups.length > 0 && (
        <SettingsSection
          title={t("desktopHealth.groupsTitle")}
          description={t("desktopHealth.groupsDescription")}
          bare
        >
          <SettingsCard>
            {summary.groups.map((group: DesktopCrashGroupDTO) => (
              <div key={group.signature} className="border-b border-border-subtle last:border-b-0">
                <button
                  type="button"
                  onClick={() => setOpen(open === group.signature ? null : group.signature)}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-bg-hover"
                  aria-expanded={open === group.signature}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm text-content">{group.message}</span>
                    <span className="block truncate text-xs text-content-faint">
                      {t(`crashReports.kind.${group.kind}`, { defaultValue: group.kind })} ·{" "}
                      {group.versions.join(", ")} ·{" "}
                      {t("desktopHealth.lastSeen", {
                        date: formatDate(group.lastSeenAt, i18n.language),
                      })}
                    </span>
                  </span>
                  <span className="shrink-0 text-right text-xs tabular-nums text-content-muted">
                    {t("desktopHealth.reports", { count: group.count })}
                    <br />
                    <span className="text-content-faint">
                      {t("desktopHealth.installationsCount", { count: group.installations })}
                    </span>
                  </span>
                </button>
                {open === group.signature && group.stack && (
                  <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-all bg-bg px-4 py-3 font-mono text-[11px] leading-4 text-content-muted">
                    {group.stack}
                  </pre>
                )}
              </div>
            ))}
          </SettingsCard>
        </SettingsSection>
      )}
    </>
  );
}
