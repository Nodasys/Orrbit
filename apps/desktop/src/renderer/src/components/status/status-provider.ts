import {
  STATUS_CAPABILITIES,
  overallMessageKey,
  type DayStatus,
  type OverallStatus,
  type PublicStatusDTO,
  type StatusCapabilityId,
  type StatusComponentDTO,
  type StatusDaySummaryDTO,
} from "@orrbit/shared";
import { api } from "../../lib/api.js";

/** Normalized status source — UI never couples to a specific host. */
export interface StatusProvider {
  readonly id: string;
  getPublicStatus(days: number): Promise<PublicStatusDTO>;
}

export class RemoteInstanceStatusProvider implements StatusProvider {
  readonly id = "remote_instance";

  getPublicStatus(days: number): Promise<PublicStatusDTO> {
    return api.getPublicStatus(days);
  }
}

/** Future centrally hosted public status feed (not hardcoded today). */
export class CentralOrrbitStatusProvider implements StatusProvider {
  readonly id = "central";

  constructor(private readonly feedUrl: string) {}

  async getPublicStatus(days: number): Promise<PublicStatusDTO> {
    const url = new URL(this.feedUrl);
    url.searchParams.set("days", String(days));
    const res = await fetch(url.toString(), { credentials: "omit" });
    if (!res.ok) throw new Error(`Status feed HTTP ${res.status}`);
    return (await res.json()) as PublicStatusDTO;
  }
}

export type MockStatusScenario =
  | "operational"
  | "degraded"
  | "partial"
  | "major"
  | "maintenance"
  | "unknown"
  | "no_history";

function buildHistory(days: number, fill: DayStatus, coverage: boolean): StatusDaySummaryDTO[] {
  const out: StatusDaySummaryDTO[] = [];
  const end = new Date();
  for (let i = days - 1; i >= 0; i -= 1) {
    const d = new Date(end);
    d.setUTCDate(end.getUTCDate() - i);
    const date = d.toISOString().slice(0, 10);
    out.push({
      date,
      overall: fill,
      incidentCount: fill === "operational" || fill === "no_data" ? 0 : 1,
      title: fill === "minor" ? "Notification delivery delays" : null,
      hasMonitoringCoverage: coverage && fill !== "no_data",
    });
  }
  return out;
}

function componentsFor(
  overall: OverallStatus,
  message?: string,
): StatusComponentDTO[] {
  const statusFor = (id: StatusCapabilityId): StatusComponentDTO => {
    if (overall === "operational") return { id, status: "operational", message: null };
    if (overall === "unknown") return { id, status: "unknown", message: null };
    if (overall === "maintenance") {
      return {
        id,
        status: id === "messaging" || id === "synchronization" ? "under_maintenance" : "operational",
        message: id === "messaging" ? message ?? null : null,
      };
    }
    if (overall === "major_outage") {
      return { id, status: "unavailable", message: message ?? null };
    }
    if (overall === "partial_outage") {
      return {
        id,
        status: id === "search" || id === "notifications" ? "partially_unavailable" : "operational",
        message: id === "notifications" ? message ?? null : null,
      };
    }
    // minor_disruption / degraded
    return {
      id,
      status: id === "notifications" ? "delayed" : "operational",
      message: id === "notifications" ? message ?? null : null,
    };
  };
  return STATUS_CAPABILITIES.map(statusFor);
}

/** Development-only mock — never used as production status. */
export class MockStatusProvider implements StatusProvider {
  readonly id = "mock";

  constructor(private readonly scenario: MockStatusScenario = "operational") {}

  async getPublicStatus(days: number): Promise<PublicStatusDTO> {
    const bounded = Math.min(90, Math.max(7, days));
    const base = {
      context: {
        type: "self_hosted" as const,
        instanceName: "Mock instance",
        operatorName: "Dev",
        labelKey: "status.context.selfHosted",
      },
      updatedAt: new Date().toISOString(),
      historyDays: bounded,
      uptimePercent: null as number | null,
      dataCoverage: "none" as const,
      activeIncidents: [] as PublicStatusDTO["activeIncidents"],
      scheduledMaintenance: [] as PublicStatusDTO["scheduledMaintenance"],
    };

    switch (this.scenario) {
      case "unknown":
        return {
          ...base,
          overallStatus: "unknown",
          overallMessageKey: overallMessageKey("unknown"),
          components: componentsFor("unknown"),
          history: buildHistory(bounded, "no_data", false),
          dataCoverage: "none",
        };
      case "no_history":
        return {
          ...base,
          overallStatus: "operational",
          overallMessageKey: overallMessageKey("operational"),
          components: componentsFor("operational"),
          history: buildHistory(bounded, "no_data", false),
          dataCoverage: "none",
          uptimePercent: null,
        };
      case "maintenance":
        return {
          ...base,
          overallStatus: "maintenance",
          overallMessageKey: overallMessageKey("maintenance"),
          components: componentsFor("maintenance", "Planned maintenance window"),
          scheduledMaintenance: [
            {
              id: "mock-maint-1",
              title: "Scheduled instance maintenance",
              lifecycle: "in_progress",
              affectedCapabilities: ["messaging", "synchronization"],
              plannedStartAt: new Date().toISOString(),
              plannedEndAt: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
              startedAt: new Date().toISOString(),
              completedAt: null,
              body: "Some features may be temporarily unavailable.",
            },
          ],
          history: buildHistory(bounded, "maintenance", true),
          dataCoverage: "full",
        };
      case "major":
        return {
          ...base,
          overallStatus: "major_outage",
          overallMessageKey: overallMessageKey("major_outage"),
          components: componentsFor("major_outage", "Service interruption"),
          activeIncidents: [
            {
              id: "mock-inc-major",
              title: "Orrbit is currently unavailable",
              lifecycle: "fix_in_progress",
              affectedCapabilities: [...STATUS_CAPABILITIES],
              startedAt: new Date(Date.now() - 30 * 60 * 1000).toISOString(),
              resolvedAt: null,
              updatedAt: new Date().toISOString(),
              updates: [
                {
                  id: "u1",
                  lifecycle: "investigating",
                  body: "We are investigating a service interruption.",
                  createdAt: new Date(Date.now() - 30 * 60 * 1000).toISOString(),
                },
                {
                  id: "u2",
                  lifecycle: "fix_in_progress",
                  body: "A fix is being applied. We will share another update soon.",
                  createdAt: new Date(Date.now() - 10 * 60 * 1000).toISOString(),
                },
              ],
            },
          ],
          history: buildHistory(bounded, "major", true),
          dataCoverage: "full",
        };
      case "partial":
        return {
          ...base,
          overallStatus: "partial_outage",
          overallMessageKey: overallMessageKey("partial_outage"),
          components: componentsFor(
            "partial_outage",
            "Some notifications may not be delivered.",
          ),
          activeIncidents: [
            {
              id: "mock-inc-partial",
              title: "Notification delivery interrupted",
              lifecycle: "identified",
              affectedCapabilities: ["notifications", "search"],
              startedAt: new Date(Date.now() - 45 * 60 * 1000).toISOString(),
              resolvedAt: null,
              updatedAt: new Date().toISOString(),
              updates: [
                {
                  id: "u1",
                  lifecycle: "investigating",
                  body: "We are investigating delayed notifications.",
                  createdAt: new Date(Date.now() - 45 * 60 * 1000).toISOString(),
                },
                {
                  id: "u2",
                  lifecycle: "identified",
                  body: "The issue has been identified and a fix is being applied.",
                  createdAt: new Date(Date.now() - 20 * 60 * 1000).toISOString(),
                },
              ],
            },
          ],
          history: buildHistory(bounded, "partial", true),
          dataCoverage: "full",
        };
      case "degraded":
        return {
          ...base,
          overallStatus: "minor_disruption",
          overallMessageKey: overallMessageKey("minor_disruption"),
          components: componentsFor(
            "minor_disruption",
            "Some notifications may arrive late.",
          ),
          activeIncidents: [
            {
              id: "mock-inc-degraded",
              title: "Delayed message synchronization",
              lifecycle: "monitoring",
              affectedCapabilities: ["notifications", "synchronization"],
              startedAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
              resolvedAt: null,
              updatedAt: new Date().toISOString(),
              updates: [
                {
                  id: "u1",
                  lifecycle: "investigating",
                  body: "Some users may see new messages appear later than usual.",
                  createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
                },
                {
                  id: "u2",
                  lifecycle: "monitoring",
                  body: "Delivery has improved. We are monitoring the service.",
                  createdAt: new Date(Date.now() - 20 * 60 * 1000).toISOString(),
                },
              ],
            },
          ],
          history: buildHistory(bounded, "minor", true),
          dataCoverage: "full",
        };
      default:
        return {
          ...base,
          overallStatus: "operational",
          overallMessageKey: overallMessageKey("operational"),
          components: componentsFor("operational"),
          history: buildHistory(bounded, "operational", true),
          dataCoverage: "full",
          uptimePercent: 100,
        };
    }
  }
}

const MOCK_KEY = "orrbit.status.mock";

export function readMockScenario(): MockStatusScenario | null {
  if (!import.meta.env.DEV) return null;
  try {
    const raw = localStorage.getItem(MOCK_KEY);
    if (!raw) return null;
    const allowed: MockStatusScenario[] = [
      "operational",
      "degraded",
      "partial",
      "major",
      "maintenance",
      "unknown",
      "no_history",
    ];
    return allowed.includes(raw as MockStatusScenario) ? (raw as MockStatusScenario) : null;
  } catch {
    return null;
  }
}

export function writeMockScenario(scenario: MockStatusScenario | null): void {
  if (!import.meta.env.DEV) return;
  try {
    if (!scenario) localStorage.removeItem(MOCK_KEY);
    else localStorage.setItem(MOCK_KEY, scenario);
  } catch {
    /* ignore */
  }
}

export function createStatusProvider(): StatusProvider {
  const mock = readMockScenario();
  if (mock) return new MockStatusProvider(mock);
  const centralFeed =
    typeof import.meta.env.VITE_ORRBIT_STATUS_FEED_URL === "string"
      ? import.meta.env.VITE_ORRBIT_STATUS_FEED_URL.trim()
      : "";
  if (centralFeed) return new CentralOrrbitStatusProvider(centralFeed);
  return new RemoteInstanceStatusProvider();
}
