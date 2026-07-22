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
}

export interface StatusManagementAccessDTO {
  canViewManagement: boolean;
  canManageIncidents: boolean;
  canManageMaintenance: boolean;
}
