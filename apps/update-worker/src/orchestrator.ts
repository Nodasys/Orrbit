import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import {
  isNewerVersion,
  satisfiesMinimum,
  type UpdateChannel,
  type UpdateManifest,
} from "@orrbit/shared";
import type {
  InstalledVersionDTO,
  UpdateAvailabilityDTO,
  UpdateHistoryEntryDTO,
  UpdateProgressDTO,
} from "@orrbit/shared";
import { config } from "./config.js";
import { logger } from "./logger.js";
import {
  assertSufficientDiskSpace,
  createBackup,
  estimateBackupSize,
} from "./backup/backup-manager.js";
import { cleanupDownload, downloadPackage } from "./download/downloader.js";
import { extractTarGzSafely, removeDirectory } from "./extract/safe-tar.js";
import { validateServiceHealth } from "./health/health-validator.js";
import {
  applyInstallPlan,
  readCurrentPointer,
  switchCurrentPointer,
  validatePackageStructure,
} from "./install/staged-install.js";
import { HttpManifestProvider } from "./manifest/http-provider.js";
import { LocalManifestProvider } from "./manifest/local-provider.js";
import type { ManifestProvider } from "./manifest/provider.js";
import {
  downloadPathFor,
  paths,
  stagingPathFor,
} from "./paths.js";
import { performRollback } from "./rollback/rollback-manager.js";
import { fileStore } from "./state/file-store.js";
import { updateLock, UpdateLockError } from "./state/lock.js";
import { verifySha256 } from "./verify/checksum.js";
import { verifyPackageSignature } from "./verify/signature.js";

const CANCELLABLE_STATES = new Set([
  "preparing",
  "creating_backup",
  "downloading",
  "verifying",
]);

const IN_PROGRESS_STATES = new Set([
  "preparing",
  "creating_backup",
  "downloading",
  "verifying",
  "installing",
  "restarting",
  "validating",
  "rollback_started",
]);

export class UpdateOrchestrator {
  private manifestProvider: ManifestProvider;
  private activeManifest: UpdateManifest | null = null;
  private pipelinePromise: Promise<void> | null = null;

  constructor() {
    this.manifestProvider = this.createManifestProvider(config.manifestSource);
  }

  setManifestProvider(source: "local" | "http"): void {
    this.manifestProvider = this.createManifestProvider(source);
  }

  private createManifestProvider(source: "local" | "http"): ManifestProvider {
    return source === "http" ? new HttpManifestProvider() : new LocalManifestProvider();
  }

  async getInstalledVersion(): Promise<InstalledVersionDTO> {
    const stored = await fileStore.loadInstalledVersion();
    if (stored) {
      return stored;
    }

    let version = "0.0.0";
    try {
      version = (await readFile(paths.versionFile, "utf8")).trim();
    } catch {
      logger.warn("VERSION file not found; using fallback version");
    }

    const pointer = await readCurrentPointer();
    return {
      version,
      buildNumber: 0,
      channel: config.channel,
      installedAt: null,
      releasePointer: pointer,
    };
  }

  async getAvailability(): Promise<UpdateAvailabilityDTO> {
    const installed = await this.getInstalledVersion();
    const operation = fileStore.getOperation();
    const availability = operation.lastAvailability;

    return {
      state: operation.state,
      currentVersion: installed.version,
      latestVersion: availability?.latestVersion ?? null,
      channel: operation.channel,
      updateAvailable: availability?.updateAvailable ?? false,
      packageSizeBytes: availability?.packageSizeBytes ?? null,
      publishedAt: availability?.publishedAt ?? null,
      releaseNotes: availability?.releaseNotes ?? null,
      restartRequired: availability?.restartRequired ?? null,
      mandatory: availability?.mandatory ?? null,
      hasIrreversibleMigration: availability?.hasIrreversibleMigration ?? false,
      lastCheckedAt: availability?.lastCheckedAt ?? null,
    };
  }

  getOperation(): UpdateProgressDTO {
    return fileStore.getProgress();
  }

  async checkForUpdates(force = false): Promise<UpdateAvailabilityDTO> {
    const operation = fileStore.getOperation();
    if (IN_PROGRESS_STATES.has(operation.state)) {
      throw new Error("Cannot check for updates while an operation is in progress");
    }

    const workerConfig = await fileStore.loadConfig();
    const channel = workerConfig.channel;
    await fileStore.updateOperation({ channel, state: "checking", message: "Checking for updates" });

    try {
      const installed = await this.getInstalledVersion();
      const manifest = await this.manifestProvider.fetchManifest(channel);
      const now = new Date().toISOString();

      if (!manifest) {
        await fileStore.updateOperation({
          state: "no_update_available",
          message: "No manifest available",
          lastAvailability: {
            latestVersion: null,
            updateAvailable: false,
            packageSizeBytes: null,
            publishedAt: null,
            releaseNotes: null,
            restartRequired: null,
            mandatory: null,
            hasIrreversibleMigration: false,
            lastCheckedAt: now,
          },
        });
        await fileStore.setState("idle", { message: null });
        return this.getAvailability();
      }

      if (!manifest.supportedArchitectures.includes(config.architecture)) {
        throw new Error(
          `Manifest does not support architecture ${config.architecture}`,
        );
      }

      if (!satisfiesMinimum(installed.version, manifest.minimumSupportedVersion)) {
        throw new Error(
          `Installed version ${installed.version} is below minimum supported ${manifest.minimumSupportedVersion}`,
        );
      }

      const updateAvailable =
        force || isNewerVersion(manifest.version, installed.version);

      this.activeManifest = updateAvailable ? manifest : null;

      const availability = {
        latestVersion: manifest.version,
        updateAvailable,
        packageSizeBytes: manifest.packageSizeBytes,
        publishedAt: manifest.publishedAt,
        releaseNotes: manifest.releaseNotes,
        restartRequired: manifest.restartRequired,
        mandatory: manifest.mandatory,
        hasIrreversibleMigration: manifest.migrations.some((m) => !m.reversible && m.required),
        lastCheckedAt: now,
      };

      await fileStore.updateOperation({
        state: updateAvailable ? "update_available" : "no_update_available",
        manifestVersion: manifest.version,
        message: updateAvailable
          ? `Update available: ${manifest.version}`
          : "System is up to date",
        lastAvailability: availability,
      });

      if (!updateAvailable) {
        await fileStore.setState("idle", { message: null });
      }

      return this.getAvailability();
    } catch (error) {
      const diagnosticReference = randomUUID();
      logger.error("Update check failed", {
        diagnosticReference,
        error: error instanceof Error ? error.message : String(error),
      });
      await fileStore.updateOperation({
        state: "failed",
        message: error instanceof Error ? error.message : "Update check failed",
        failureStage: "checking",
        diagnosticReference,
      });
      throw error;
    }
  }

  async startInstall(targetVersion: string, channel?: UpdateChannel): Promise<UpdateProgressDTO> {
    const operation = fileStore.getOperation();
    if (IN_PROGRESS_STATES.has(operation.state)) {
      throw new Error("An update operation is already in progress");
    }

    const workerConfig = await fileStore.loadConfig();
    if (!workerConfig.enabled) {
      throw new Error("Updates are disabled");
    }

    const effectiveChannel = channel ?? workerConfig.channel;
    let manifest = this.activeManifest;

    if (!manifest || manifest.version !== targetVersion || manifest.channel !== effectiveChannel) {
      this.manifestProvider = this.createManifestProvider(workerConfig.manifestSource);
      manifest = await this.manifestProvider.fetchManifest(effectiveChannel);
    }

    if (!manifest || manifest.version !== targetVersion) {
      throw new Error(`No manifest found for version ${targetVersion}`);
    }

    this.activeManifest = manifest;
    const installed = await this.getInstalledVersion();
    const operationId = randomUUID();

    await fileStore.updateOperation({
      operationId,
      state: "preparing",
      step: "preparing",
      stepLabel: "Preparing update",
      message: `Preparing update to ${targetVersion}`,
      targetVersion,
      previousVersion: installed.version,
      channel: effectiveChannel,
      canCancel: true,
      cancelRequested: false,
      historyRecorded: false,
      failureStage: null,
      rollbackStatus: "none",
      diagnosticReference: null,
      downloadTotalBytes: manifest.packageSizeBytes,
      downloadCompletedBytes: 0,
      downloadPercent: 0,
      packagePath: null,
      stagingPath: null,
      backupId: null,
      releasePath: null,
    });

    this.pipelinePromise = this.runInstallPipeline(manifest, workerConfig).catch((error) => {
      logger.error("Install pipeline crashed", {
        error: error instanceof Error ? error.message : String(error),
      });
    });

    return fileStore.getProgress();
  }

  async cancel(operationId: string): Promise<UpdateProgressDTO> {
    const operation = fileStore.getOperation();
    if (operation.operationId !== operationId) {
      throw new Error("Unknown operation id");
    }
    if (!CANCELLABLE_STATES.has(operation.state)) {
      throw new Error(`Operation in state ${operation.state} cannot be cancelled`);
    }

    await fileStore.updateOperation({
      cancelRequested: true,
      message: "Cancellation requested",
    });
    return fileStore.getProgress();
  }

  private async runInstallPipeline(
    manifest: UpdateManifest,
    workerConfig: Awaited<ReturnType<typeof fileStore.loadConfig>>,
  ): Promise<void> {
    const operation = fileStore.getOperation();
    const operationId = operation.operationId;
    let backupId: string | null = null;

    try {
      await updateLock.acquire(operationId);

      if (await this.shouldCancel()) {
        await this.finishCancelled();
        return;
      }

      await fileStore.setStep("creating_backup", "Creating backup", "Creating pre-update backup");
      await fileStore.updateOperation({ state: "creating_backup", canCancel: true });

      const requiredSpace = Math.max(
        manifest.minimumFreeStorageBytes,
        manifest.packageSizeBytes * 3,
        await estimateBackupSize(),
      );
      await assertSufficientDiskSpace(requiredSpace);
      const backup = await createBackup(operation.previousVersion ?? "unknown");
      backupId = backup.backupId;
      await fileStore.updateOperation({ backupId, step: "creating_backup" });

      if (await this.shouldCancel()) {
        await this.finishCancelled();
        return;
      }

      const packagePath = downloadPathFor(operationId, manifest.version);
      await fileStore.setStep("downloading", "Downloading update", "Downloading update package");
      await fileStore.updateOperation({
        state: "downloading",
        packagePath,
        canCancel: true,
      });

      await downloadPackage({
        url: manifest.downloadUrl,
        destination: packagePath,
        maxBytes: config.maxPackageBytes,
        timeoutMs: workerConfig.downloadTimeoutSeconds * 1000,
        onProgress: async (progress) => {
          await fileStore.updateOperation({
            downloadTotalBytes: progress.totalBytes ?? manifest.packageSizeBytes,
            downloadCompletedBytes: progress.completedBytes,
            downloadPercent: progress.percent,
          });
        },
      });

      if (await this.shouldCancel()) {
        await cleanupDownload(packagePath);
        await this.finishCancelled();
        return;
      }

      await fileStore.setStep("verifying", "Verifying package", "Verifying package integrity");
      await fileStore.updateOperation({ state: "verifying", canCancel: false });

      const checksumValid = await verifySha256(packagePath, manifest.sha256);
      if (!checksumValid) {
        throw new Error("Package checksum verification failed");
      }

      const signatureResult = await verifyPackageSignature(packagePath, manifest);
      if (!signatureResult.verified) {
        throw new Error(signatureResult.reason ?? "Package signature verification failed");
      }

      const stagingPath = stagingPathFor(operationId);
      await removeDirectory(stagingPath);
      await extractTarGzSafely(packagePath, stagingPath);
      const installPlan = await validatePackageStructure(stagingPath);

      if (installPlan.version !== manifest.version) {
        throw new Error("Install plan version does not match manifest version");
      }

      await fileStore.setStep("installing", "Installing update", "Applying update package");
      await fileStore.updateOperation({
        state: "installing",
        stagingPath,
        canCancel: false,
      });

      const releasePath = await applyInstallPlan(stagingPath, installPlan);
      await switchCurrentPointer(manifest.version, operation.previousVersion);
      await fileStore.updateOperation({ releasePath });

      await fileStore.setStep("restarting", "Restarting services", "Waiting for services to restart");
      await fileStore.updateOperation({ state: "restarting", canCancel: false });
      await this.signalRestart(manifest);

      await fileStore.setStep("validating", "Validating system", "Validating system health");
      await fileStore.updateOperation({ state: "validating" });

      const health = await validateServiceHealth(
        workerConfig.validationTimeoutSeconds * 1000,
      );
      if (!health.healthy) {
        throw new Error("Post-update health validation failed");
      }

      await fileStore.setStep("completed", "Update completed", `Updated to ${manifest.version}`);
      await fileStore.updateOperation({
        state: "completed",
        rollbackStatus: "none",
        canCancel: false,
      });

      await fileStore.saveInstalledVersion({
        version: manifest.version,
        buildNumber: manifest.buildNumber,
        channel: manifest.channel,
        installedAt: new Date().toISOString(),
        releasePointer: manifest.version,
      });

      await this.recordHistory("completed", null);
      await cleanupDownload(packagePath);
      await removeDirectory(stagingPath);
      await fileStore.resetOperation(true);
      this.activeManifest = null;
    } catch (error) {
      const diagnosticReference = randomUUID();
      const message = error instanceof Error ? error.message : "Update failed";
      const failureStage = fileStore.getOperation().state;

      logger.error("Update pipeline failed", {
        diagnosticReference,
        failureStage,
        error: message,
      });

      await fileStore.updateOperation({
        state: "failed",
        message,
        failureStage,
        diagnosticReference,
        canCancel: false,
      });

      if (workerConfig.automaticRollbackEnabled) {
        await this.executeRollback(backupId, diagnosticReference);
      } else {
        await this.recordHistory("failed", failureStage);
      }
    } finally {
      await updateLock.release();
    }
  }

  private async executeRollback(
    backupId: string | null,
    diagnosticReference: string,
  ): Promise<void> {
    await fileStore.updateOperation({
      state: "rollback_started",
      rollbackStatus: "started",
      message: "Automatic rollback started",
    });

    try {
      const result = await performRollback(backupId);
      if (!result.success) {
        throw new Error(result.message);
      }
      await fileStore.updateOperation({
        state: "rollback_completed",
        rollbackStatus: "completed",
        message: result.message,
      });
      await this.recordHistory("rollback_completed", fileStore.getOperation().failureStage);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Rollback failed";
      await fileStore.updateOperation({
        state: "failed",
        rollbackStatus: "failed",
        message,
        diagnosticReference,
      });
      await this.recordHistory("failed", fileStore.getOperation().failureStage);
    }
  }

  private async shouldCancel(): Promise<boolean> {
    return fileStore.getOperation().cancelRequested;
  }

  private async finishCancelled(): Promise<void> {
    await fileStore.updateOperation({
      state: "cancelled",
      message: "Update cancelled",
      canCancel: false,
    });
    await this.recordHistory("cancelled", fileStore.getOperation().failureStage);
    await fileStore.resetOperation(true);
    this.activeManifest = null;
  }

  private async signalRestart(manifest: UpdateManifest): Promise<void> {
    const marker = {
      version: manifest.version,
      restartRequired: manifest.restartRequired,
      fullSystemRestartRequired: manifest.fullSystemRestartRequired,
      requestedAt: new Date().toISOString(),
    };
    const { writeFile, mkdir } = await import("node:fs/promises");
    const { join, dirname } = await import("node:path");
    const markerPath = join(paths.stateDir, "restart-requested.json");
    await mkdir(dirname(markerPath), { recursive: true });
    await writeFile(markerPath, JSON.stringify(marker, null, 2), "utf8");
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }

  private async recordHistory(
    status: UpdateHistoryEntryDTO["status"],
    failureStage: string | null,
  ): Promise<void> {
    const operation = fileStore.getOperation();
    if (operation.historyRecorded) return;

    const entry: UpdateHistoryEntryDTO = {
      id: operation.operationId,
      previousVersion: operation.previousVersion ?? "unknown",
      targetVersion: operation.targetVersion ?? "unknown",
      channel: operation.channel,
      status,
      initiatedByUserId: null,
      initiatedByDisplayName: null,
      backupId: operation.backupId,
      failureStage,
      rollbackStatus: operation.rollbackStatus ?? "none",
      diagnosticReference: operation.diagnosticReference,
      startedAt: operation.startedAt,
      completedAt: new Date().toISOString(),
    };

    await fileStore.appendHistory(entry);
    await fileStore.updateOperation({ historyRecorded: true });
  }

  async waitForPipeline(): Promise<void> {
    if (this.pipelinePromise) {
      await this.pipelinePromise;
    }
  }
}

export const orchestrator = new UpdateOrchestrator();

export { UpdateLockError };
