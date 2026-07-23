import type {
  InstallationState,
  InstallationValidationStage,
  InstallationWizardStep,
} from "../schemas/installation.js";

export interface InstallationStatusDTO {
  configured: boolean;
  state: InstallationState;
  currentStep: InstallationWizardStep;
  completedSteps: InstallationWizardStep[];
  totalSteps: number;
  stepIndex: number;
  canAccessApplication: boolean;
}

export interface InstallationProgressDTO {
  state: InstallationState;
  currentStep: InstallationWizardStep;
  completedSteps: InstallationWizardStep[];
  validationStage: InstallationValidationStage | null;
  validationMessage: string | null;
  failureStage: string | null;
  failureCode: string | null;
  correctionStep: InstallationWizardStep | null;
  retryable: boolean;
  diagnosticReference: string | null;
}

export interface StorageOptionDTO {
  id: string;
  label: string;
  mode: "recommended" | "custom" | "external";
  path: string;
  totalBytes: number | null;
  availableBytes: number | null;
  minimumRequiredBytes: number;
  writable: boolean;
  safe: boolean;
  recommended: boolean;
}

export interface StorageTestResultDTO {
  ok: boolean;
  message: string;
}

export interface NetworkOptionsDTO {
  localOnly: boolean;
  suggestedHostname: string;
  suggestedPort: number;
  currentAccessUrl: string;
  localNetworkAccessAvailable: boolean;
}

export interface NetworkTestResultDTO {
  ok: boolean;
  message: string;
  accessUrl: string | null;
  qrCodeDataUrl: string | null;
}

export interface BackupTestResultDTO {
  ok: boolean;
  message: string;
  backupId: string | null;
  nextScheduledAt: string | null;
}

export interface InstallationReviewDTO {
  language: string;
  administratorUsername: string;
  administratorDisplayName: string;
  administratorEmail: string;
  instanceName: string;
  timeZone: string;
  storageLabel: string;
  localNetworkAccess: boolean;
  accessUrl: string | null;
  startAutomatically: boolean;
  automaticBackups: boolean;
  backupFrequency: string;
  backupLocation: string;
  retentionCount: number;
}

export interface InstallationCompleteDTO {
  instanceName: string;
  version: string;
  accessUrl: string | null;
  localNetworkAccess: boolean;
  nextBackupAt: string | null;
}

export interface InstallationAdministratorResultDTO {
  user: { id: string; email: string; displayName: string | null; username: string };
  tokens: { accessToken: string; refreshToken: string; sessionId: string };
  installationSessionToken: string;
}
