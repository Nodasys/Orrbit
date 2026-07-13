import type { UpdateChannel, UpdateProgressStep, UpdateState } from "../schemas/update.js";

export interface InstalledVersionDTO {
  version: string;
  buildNumber: number;
  channel: UpdateChannel;
  installedAt: string | null;
  releasePointer: string | null;
}

export interface UpdateConfigDTO {
  enabled: boolean;
  automaticChecksEnabled: boolean;
  checkIntervalHours: number;
  channel: UpdateChannel;
  manifestSource: string;
  automaticRollbackEnabled: boolean;
  downloadTimeoutSeconds: number;
  validationTimeoutSeconds: number;
}

export interface UpdateAvailabilityDTO {
  state: UpdateState;
  currentVersion: string;
  latestVersion: string | null;
  channel: UpdateChannel;
  updateAvailable: boolean;
  packageSizeBytes: number | null;
  publishedAt: string | null;
  releaseNotes: string | null;
  restartRequired: boolean | null;
  mandatory: boolean | null;
  hasIrreversibleMigration: boolean;
  lastCheckedAt: string | null;
}

export interface UpdateProgressDTO {
  operationId: string;
  state: UpdateState;
  step: UpdateProgressStep | null;
  stepLabel: string | null;
  message: string | null;
  downloadTotalBytes: number | null;
  downloadCompletedBytes: number | null;
  downloadPercent: number | null;
  startedAt: string;
  updatedAt: string;
  canCancel: boolean;
  targetVersion: string | null;
  previousVersion: string | null;
  failureStage: string | null;
  rollbackStatus: "none" | "started" | "completed" | "failed" | null;
  diagnosticReference: string | null;
}

export interface UpdateHistoryEntryDTO {
  id: string;
  previousVersion: string;
  targetVersion: string;
  channel: UpdateChannel;
  status: UpdateState;
  initiatedByUserId: string | null;
  initiatedByDisplayName: string | null;
  backupId: string | null;
  failureStage: string | null;
  rollbackStatus: "none" | "started" | "completed" | "failed";
  diagnosticReference: string | null;
  startedAt: string;
  completedAt: string | null;
}

export interface SystemHealthDTO {
  status: "ok" | "degraded" | "down";
  version: string;
  buildNumber: number;
  checks: Array<{
    name: string;
    status: "ok" | "failed";
    message?: string;
  }>;
}
