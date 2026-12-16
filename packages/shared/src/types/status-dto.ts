import type {
  ComponentStatus,
  DayStatus,
  IncidentLifecycle,
  MaintenanceLifecycle,
  OverallStatus,
  StatusCapabilityId,
  StatusContextType,
} from "../constants/status.js";

export interface StatusContextDTO {
  type: StatusContextType;
  instanceName: string | null;
  operatorName: string | null;
  labelKey: string;
}

export interface StatusComponentDTO {
  id: StatusCapabilityId;
  status: ComponentStatus;
  message: string | null;
}

export interface StatusIncidentUpdateDTO {
  id: string;
  lifecycle: IncidentLifecycle;
  body: string;
  createdAt: string;
}

export interface StatusIncidentDTO {
  id: string;
  title: string;
  lifecycle: IncidentLifecycle;
  affectedCapabilities: StatusCapabilityId[];
  startedAt: string;
  resolvedAt: string | null;
  updatedAt: string;
  updates: StatusIncidentUpdateDTO[];
}

export interface StatusMaintenanceDTO {
  id: string;
  title: string;
  lifecycle: MaintenanceLifecycle;
  affectedCapabilities: StatusCapabilityId[];
  plannedStartAt: string;
  plannedEndAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  body: string | null;
}

export interface StatusDaySummaryDTO {
  date: string;
  overall: DayStatus;
  incidentCount: number;
  title: string | null;
  hasMonitoringCoverage: boolean;
}

/** Result of the server's own IPv6 check, run every minute. */
export interface StatusIpv6DTO {
  status: "operational" | "unavailable" | "unknown";
  checkedAt: string;
  /** Share of successful checks over the last 24 hours. */
  availabilityPercent: number | null;
  /** Times the connection dropped and came back by itself over the last 24 hours. */
  recoveries: number;
  /** Last check without an answer, within the 7 days that are kept. */
  lastFailureAt: string | null;
}

export interface PublicStatusDTO {
  context: StatusContextDTO;
  overallStatus: OverallStatus;
  overallMessageKey: string;
  updatedAt: string;
  components: StatusComponentDTO[];
  activeIncidents: StatusIncidentDTO[];
  scheduledMaintenance: StatusMaintenanceDTO[];
  history: StatusDaySummaryDTO[];
  historyDays: number;
  /** Only set when coverage is sufficient — never fabricate. */
  uptimePercent: number | null;
  dataCoverage: "full" | "partial" | "none";
  /** Missing on older servers, null when the server does not run the check. */
  ipv6?: StatusIpv6DTO | null;
}

export interface StatusManagementAccessDTO {
  canViewManagement: boolean;
  canManageIncidents: boolean;
  canManageMaintenance: boolean;
}
