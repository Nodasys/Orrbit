/** User-facing System Status capabilities (never infrastructure names). */
export const STATUS_CAPABILITIES = [
  "messaging",
  "notifications",
  "synchronization",
  "search",
  "accounts",
  "workspaces",
] as const;

export type StatusCapabilityId = (typeof STATUS_CAPABILITIES)[number];

export const STATUS_CAPABILITY_LABEL_KEYS: Record<StatusCapabilityId, string> = {
  messaging: "status.capabilities.messaging",
  notifications: "status.capabilities.notifications",
  synchronization: "status.capabilities.synchronization",
  search: "status.capabilities.search",
  accounts: "status.capabilities.accounts",
  workspaces: "status.capabilities.workspaces",
};

/** Overall page status. */
export const OVERALL_STATUS = [
  "operational",
  "minor_disruption",
  "partial_outage",
  "major_outage",
  "maintenance",
  "unknown",
] as const;

export type OverallStatus = (typeof OVERALL_STATUS)[number];

/** Per-capability status. */
export const COMPONENT_STATUS = [
  "operational",
  "delayed",
  "degraded",
  "partially_unavailable",
  "unavailable",
  "under_maintenance",
  "unknown",
] as const;

export type ComponentStatus = (typeof COMPONENT_STATUS)[number];

/** Daily history cell. */
export const DAY_STATUS = [
  "operational",
  "minor",
  "partial",
  "major",
  "maintenance",
  "no_data",
] as const;

export type DayStatus = (typeof DAY_STATUS)[number];

export const INCIDENT_LIFECYCLE = [
  "investigating",
  "identified",
  "fix_in_progress",
  "monitoring",
  "resolved",
] as const;

export type IncidentLifecycle = (typeof INCIDENT_LIFECYCLE)[number];

export const MAINTENANCE_LIFECYCLE = [
  "scheduled",
  "in_progress",
  "completed",
  "cancelled",
] as const;

export type MaintenanceLifecycle = (typeof MAINTENANCE_LIFECYCLE)[number];

export type StatusContextType = "central" | "self_hosted" | "local" | "unknown";
