import {
  type ComponentStatus,
  type DayStatus,
  type OverallStatus,
  STATUS_CAPABILITIES,
  type StatusCapabilityId,
} from "../constants/status.js";

const SEVERITY: Record<ComponentStatus, number> = {
  operational: 0,
  delayed: 1,
  degraded: 2,
  partially_unavailable: 3,
  under_maintenance: 3,
  unavailable: 4,
  unknown: 1,
};

export function worstComponentStatus(statuses: ComponentStatus[]): ComponentStatus {
  if (statuses.length === 0) return "unknown";
  return statuses.reduce((worst, next) => (SEVERITY[next] > SEVERITY[worst] ? next : worst));
}

/**
 * Map capability states → global user-facing status.
 * Optional/unknown alone never becomes major_outage.
 */
export function aggregateOverallStatus(input: {
  components: Array<{ id: StatusCapabilityId; status: ComponentStatus }>;
  hasActiveMaintenance: boolean;
  hasActiveIncident: boolean;
}): OverallStatus {
  if (input.hasActiveMaintenance) return "maintenance";

  const statuses = input.components.map((c) => c.status);
  const known = statuses.filter((s) => s !== "unknown");
  if (known.length === 0) return "unknown";

  const unavailable = known.filter((s) => s === "unavailable").length;
  const partial = known.filter(
    (s) => s === "partially_unavailable" || s === "under_maintenance",
  ).length;
  const degraded = known.filter((s) => s === "degraded" || s === "delayed").length;

  if (unavailable >= Math.ceil(known.length / 2)) return "major_outage";
  if (unavailable >= 1 || partial >= 2) return "partial_outage";
  if (partial >= 1 || degraded >= 1 || input.hasActiveIncident) return "minor_disruption";
  return "operational";
}

export function overallMessageKey(status: OverallStatus): string {
  switch (status) {
    case "operational":
      return "status.overall.operationalDesc";
    case "minor_disruption":
      return "status.overall.minorDisruption";
    case "partial_outage":
      return "status.overall.partialOutage";
    case "major_outage":
      return "status.overall.majorOutage";
    case "maintenance":
      return "status.overall.maintenanceDesc";
    default:
      return "status.overall.unknownDesc";
  }
}

/** Map internal health check results to user-facing capabilities (no infra names leaked). */
export function mapHealthToComponents(input: {
  applicationOk: boolean;
  dataOk: boolean;
  cacheOk: boolean;
  storageOk: boolean;
}): Array<{ id: StatusCapabilityId; status: ComponentStatus; messageKey: string | null }> {
  const coreOk = input.applicationOk && input.dataOk;
  const messaging: ComponentStatus = coreOk ? "operational" : "unavailable";
  const sync: ComponentStatus =
    !input.cacheOk && coreOk
      ? "delayed"
      : messaging === "unavailable"
        ? "unavailable"
        : "operational";
  const search: ComponentStatus = coreOk
    ? input.cacheOk
      ? "operational"
      : "degraded"
    : "unavailable";
  const accounts: ComponentStatus = coreOk ? "operational" : "unavailable";
  const workspaces: ComponentStatus = coreOk ? "operational" : "unavailable";
  const notifications: ComponentStatus = !input.cacheOk && coreOk ? "delayed" : messaging;

  return STATUS_CAPABILITIES.map((id) => {
    const status =
      id === "messaging"
        ? messaging
        : id === "notifications"
          ? notifications
          : id === "synchronization"
            ? sync
            : id === "search"
              ? search
              : id === "accounts"
                ? accounts
                : workspaces;
    return {
      id,
      status,
      messageKey:
        status === "delayed"
          ? "status.messages.delayed"
          : status === "degraded"
            ? "status.messages.degraded"
            : status === "unavailable"
              ? "status.messages.unavailable"
              : null,
    };
  });
}

export function dayStatusFromOverall(overall: OverallStatus): DayStatus {
  switch (overall) {
    case "operational":
      return "operational";
    case "minor_disruption":
      return "minor";
    case "partial_outage":
      return "partial";
    case "major_outage":
      return "major";
    case "maintenance":
      return "maintenance";
    default:
      return "no_data";
  }
}

/** Uptime % only when enough days have monitoring coverage. */
export function computeUptimePercent(
  days: Array<{ overall: DayStatus; hasMonitoringCoverage: boolean }>,
): number | null {
  const covered = days.filter((d) => d.hasMonitoringCoverage && d.overall !== "no_data");
  if (covered.length < 7) return null;
  const good = covered.filter(
    (d) => d.overall === "operational" || d.overall === "maintenance",
  ).length;
  return Math.round((good / covered.length) * 1000) / 10;
}
