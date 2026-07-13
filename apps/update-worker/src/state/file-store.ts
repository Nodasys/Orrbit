import { randomUUID } from "node:crypto";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import type {
  UpdateChannel,
  UpdateProgressStep,
  UpdateState,
} from "@orrbit/shared";
import type { UpdateHistoryEntryDTO, UpdateProgressDTO } from "@orrbit/shared";
import { paths } from "../paths.js";

export interface StoredOperation extends UpdateProgressDTO {
  channel: UpdateChannel;
  manifestVersion: string | null;
  packagePath: string | null;
  stagingPath: string | null;
  backupId: string | null;
  releasePath: string | null;
  cancelRequested: boolean;
  historyRecorded: boolean;
  lastAvailability: {
    latestVersion: string | null;
    updateAvailable: boolean;
    packageSizeBytes: number | null;
    publishedAt: string | null;
    releaseNotes: string | null;
    restartRequired: boolean | null;
    mandatory: boolean | null;
    hasIrreversibleMigration: boolean;
    lastCheckedAt: string | null;
  } | null;
}

export interface PersistedUpdateConfig {
  enabled: boolean;
  automaticChecksEnabled: boolean;
  checkIntervalHours: number;
  channel: UpdateChannel;
  manifestSource: "local" | "http";
  automaticRollbackEnabled: boolean;
  downloadTimeoutSeconds: number;
  validationTimeoutSeconds: number;
}

export interface InstalledVersionRecord {
  version: string;
  buildNumber: number;
  channel: UpdateChannel;
  installedAt: string | null;
  releasePointer: string | null;
}

const DEFAULT_CONFIG: PersistedUpdateConfig = {
  enabled: true,
  automaticChecksEnabled: false,
  checkIntervalHours: 24,
  channel: "stable",
  manifestSource: "local",
  automaticRollbackEnabled: true,
  downloadTimeoutSeconds: 600,
  validationTimeoutSeconds: 120,
};

function defaultOperation(): StoredOperation {
  const now = new Date().toISOString();
  return {
    operationId: randomUUID(),
    state: "idle",
    step: null,
    stepLabel: null,
    message: null,
    downloadTotalBytes: null,
    downloadCompletedBytes: null,
    downloadPercent: null,
    startedAt: now,
    updatedAt: now,
    canCancel: false,
    targetVersion: null,
    previousVersion: null,
    failureStage: null,
    rollbackStatus: "none",
    diagnosticReference: null,
    channel: "stable",
    manifestVersion: null,
    packagePath: null,
    stagingPath: null,
    backupId: null,
    releasePath: null,
    cancelRequested: false,
    historyRecorded: false,
    lastAvailability: null,
  };
}

async function readJsonFile<T>(filePath: string): Promise<T | null> {
  try {
    const raw = await readFile(filePath, "utf8");
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

async function writeJsonFile(filePath: string, value: unknown): Promise<void> {
  await mkdir(dirname(filePath), { recursive: true });
  await writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

export class FileStore {
  private operation: StoredOperation = defaultOperation();

  async initialize(): Promise<void> {
    const stored = await readJsonFile<StoredOperation>(paths.operationFile);
    if (stored) {
      this.operation = { ...defaultOperation(), ...stored };
    }
  }

  getOperation(): StoredOperation {
    return { ...this.operation };
  }

  getProgress(): UpdateProgressDTO {
    const {
      channel: _channel,
      manifestVersion: _manifestVersion,
      packagePath: _packagePath,
      stagingPath: _stagingPath,
      backupId: _backupId,
      releasePath: _releasePath,
      cancelRequested: _cancelRequested,
      historyRecorded: _historyRecorded,
      lastAvailability: _lastAvailability,
      ...progress
    } = this.operation;
    return progress;
  }

  async updateOperation(patch: Partial<StoredOperation>): Promise<StoredOperation> {
    this.operation = {
      ...this.operation,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    await writeJsonFile(paths.operationFile, this.operation);
    return this.getOperation();
  }

  async resetOperation(preserveAvailability = true): Promise<StoredOperation> {
    const availability = preserveAvailability ? this.operation.lastAvailability : null;
    const previousVersion = this.operation.previousVersion;
    this.operation = {
      ...defaultOperation(),
      previousVersion,
      lastAvailability: availability,
      channel: this.operation.channel,
    };
    await writeJsonFile(paths.operationFile, this.operation);
    return this.getOperation();
  }

  async setState(
    state: UpdateState,
    patch: Partial<StoredOperation> = {},
  ): Promise<StoredOperation> {
    return this.updateOperation({ state, ...patch });
  }

  async setStep(
    step: UpdateProgressStep,
    stepLabel: string,
    message?: string,
  ): Promise<StoredOperation> {
    return this.updateOperation({
      step,
      stepLabel,
      message: message ?? stepLabel,
    });
  }

  async loadConfig(): Promise<PersistedUpdateConfig> {
    const stored = await readJsonFile<PersistedUpdateConfig>(paths.configFile);
    return stored ? { ...DEFAULT_CONFIG, ...stored } : { ...DEFAULT_CONFIG };
  }

  async saveConfig(config: PersistedUpdateConfig): Promise<PersistedUpdateConfig> {
    await writeJsonFile(paths.configFile, config);
    return config;
  }

  async loadInstalledVersion(): Promise<InstalledVersionRecord | null> {
    return readJsonFile<InstalledVersionRecord>(paths.installedFile);
  }

  async saveInstalledVersion(record: InstalledVersionRecord): Promise<void> {
    await writeJsonFile(paths.installedFile, record);
  }

  async appendHistory(entry: UpdateHistoryEntryDTO): Promise<void> {
    await mkdir(dirname(paths.historyFile), { recursive: true });
    await writeFile(paths.historyFile, `${JSON.stringify(entry)}\n`, {
      encoding: "utf8",
      flag: "a",
    });
  }

  async readHistory(limit = 50): Promise<UpdateHistoryEntryDTO[]> {
    try {
      const raw = await readFile(paths.historyFile, "utf8");
      const lines = raw.trim().split("\n").filter(Boolean);
      return lines
        .slice(-limit)
        .map((line) => JSON.parse(line) as UpdateHistoryEntryDTO)
        .reverse();
    } catch {
      return [];
    }
  }
}

export const fileStore = new FileStore();
