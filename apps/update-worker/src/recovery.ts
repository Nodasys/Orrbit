import { logger } from "./logger.js";
import { fileStore } from "./state/file-store.js";
import { updateLock } from "./state/lock.js";
import { orchestrator } from "./orchestrator.js";
import { performRollback } from "./rollback/rollback-manager.js";
import { validateServiceHealth } from "./health/health-validator.js";
import { cleanupDownload } from "./download/downloader.js";
import { removeDirectory } from "./extract/safe-tar.js";

const RECOVERABLE_STATES = new Set([
  "preparing",
  "creating_backup",
  "downloading",
  "verifying",
  "installing",
  "restarting",
  "validating",
  "rollback_started",
]);

export async function recoverInterruptedOperation(): Promise<void> {
  await fileStore.initialize();
  const operation = fileStore.getOperation();

  if (!RECOVERABLE_STATES.has(operation.state)) {
    logger.info("No interrupted update operation to recover", { state: operation.state });
    return;
  }

  logger.warn("Detected interrupted update operation", {
    operationId: operation.operationId,
    state: operation.state,
  });

  const workerConfig = await fileStore.loadConfig();

  if (operation.state === "rollback_started") {
    try {
      const result = await performRollback(operation.backupId);
      await fileStore.updateOperation({
        state: result.success ? "rollback_completed" : "failed",
        rollbackStatus: result.success ? "completed" : "failed",
        message: result.message,
      });
    } catch (error) {
      await fileStore.updateOperation({
        state: "failed",
        rollbackStatus: "failed",
        message: error instanceof Error ? error.message : "Rollback recovery failed",
      });
    } finally {
      await updateLock.releaseForce();
    }
    return;
  }

  if (operation.state === "validating" || operation.state === "restarting") {
    const health = await validateServiceHealth(workerConfig.validationTimeoutSeconds * 1000, 3);
    if (health.healthy) {
      await fileStore.updateOperation({
        state: "completed",
        message: "Recovered completed update after interruption",
      });
      await fileStore.resetOperation(true);
      await updateLock.releaseForce();
      return;
    }
  }

  if (workerConfig.automaticRollbackEnabled) {
    await fileStore.updateOperation({
      state: "rollback_started",
      rollbackStatus: "started",
      message: "Recovering interrupted operation via rollback",
    });
    try {
      const result = await performRollback(operation.backupId);
      await fileStore.updateOperation({
        state: result.success ? "rollback_completed" : "failed",
        rollbackStatus: result.success ? "completed" : "failed",
        message: result.message,
      });
    } catch (error) {
      await fileStore.updateOperation({
        state: "failed",
        rollbackStatus: "failed",
        message: error instanceof Error ? error.message : "Recovery rollback failed",
      });
    }
  } else {
    await fileStore.updateOperation({
      state: "failed",
      message: "Interrupted update operation requires manual intervention",
      failureStage: operation.state,
    });
  }

  if (operation.packagePath) {
    await cleanupDownload(operation.packagePath);
  }
  if (operation.stagingPath) {
    await removeDirectory(operation.stagingPath);
  }

  await updateLock.releaseForce();
}
