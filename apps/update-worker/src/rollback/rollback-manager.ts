import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import * as tar from "tar";
import {
  readCurrentPointer,
  readPreviousPointer,
  switchCurrentPointer,
} from "../install/staged-install.js";
import { logger } from "../logger.js";
import { backupArchiveFor, paths } from "../paths.js";
import { fileStore } from "../state/file-store.js";

export interface RollbackResult {
  restoredVersion: string | null;
  backupId: string | null;
  success: boolean;
  message: string;
}

async function extractBackup(archivePath: string, destinationDir: string): Promise<void> {
  await mkdir(destinationDir, { recursive: true });
  await tar.extract({
    file: archivePath,
    cwd: destinationDir,
    strict: true,
  });
}

export async function restoreFromBackup(backupId: string): Promise<RollbackResult> {
  const archivePath = backupArchiveFor(backupId);
  const tempDir = join(paths.backupsDir, `${backupId}-restore`);
  await extractBackup(archivePath, tempDir);

  const restoredFiles: string[] = [];

  const restoreMap = [
    { label: "version", target: paths.versionFile, sourceName: "version.txt" },
    { label: "env", target: paths.envFile, sourceName: "env.txt" },
    { label: "deploy", target: paths.deployConfigFile, sourceName: "deploy.yml" },
    { label: "installed", target: paths.installedFile, sourceName: "installed.txt" },
  ] as const;

  for (const item of restoreMap) {
    const source = join(tempDir, item.sourceName);
    try {
      await copyFile(source, item.target);
      restoredFiles.push(item.label);
    } catch {
      // optional file
    }
  }

  const { rm } = await import("node:fs/promises");
  await rm(tempDir, { recursive: true, force: true });

  let restoredVersion: string | null = null;
  try {
    restoredVersion = (await readFile(paths.versionFile, "utf8")).trim();
  } catch {
    restoredVersion = await readPreviousPointer();
  }

  if (restoredVersion) {
    await switchCurrentPointer(restoredVersion, null);
    await fileStore.saveInstalledVersion({
      version: restoredVersion,
      buildNumber: 0,
      channel: fileStore.getOperation().channel,
      installedAt: new Date().toISOString(),
      releasePointer: restoredVersion,
    });
  }

  logger.info("Backup restored", { backupId, restoredVersion, restoredFiles });
  return {
    restoredVersion,
    backupId,
    success: Boolean(restoredVersion),
    message: restoredVersion
      ? `Restored version ${restoredVersion}`
      : "Backup restored but version could not be determined",
  };
}

export async function rollbackToPreviousPointer(): Promise<RollbackResult> {
  const previous = await readPreviousPointer();
  const current = await readCurrentPointer();
  if (!previous) {
    return {
      restoredVersion: null,
      backupId: null,
      success: false,
      message: "No previous release pointer available",
    };
  }

  await writeFile(paths.versionFile, `${previous}\n`, "utf8");
  await switchCurrentPointer(previous, current);

  await fileStore.saveInstalledVersion({
    version: previous,
    buildNumber: 0,
    channel: fileStore.getOperation().channel,
    installedAt: new Date().toISOString(),
    releasePointer: previous,
  });

  logger.info("Rolled back to previous pointer", { previous, current });
  return {
    restoredVersion: previous,
    backupId: null,
    success: true,
    message: `Rolled back from ${current ?? "unknown"} to ${previous}`,
  };
}

export async function performRollback(backupId: string | null): Promise<RollbackResult> {
  if (backupId) {
    return restoreFromBackup(backupId);
  }
  return rollbackToPreviousPointer();
}
