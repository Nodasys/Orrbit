import { randomUUID } from "node:crypto";
import { access, copyFile, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { statfs } from "node:fs/promises";
import { join } from "node:path";
import * as tar from "tar";
import { backupArchiveFor, paths } from "../paths.js";
import { logger } from "../logger.js";

export interface BackupMetadata {
  backupId: string;
  createdAt: string;
  previousVersion: string;
  files: string[];
  archivePath: string;
  sizeBytes: number;
  fullDataBackupId: string;
}

const BACKUP_ENTRIES = [
  { label: "version", path: paths.versionFile, required: true },
  { label: "env", path: paths.envFile, required: false },
  { label: "deploy", path: paths.deployConfigFile, required: false },
  { label: "installed", path: paths.installedFile, required: false },
] as const;

async function fileExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

export async function estimateBackupSize(): Promise<number> {
  let total = 0;
  for (const entry of BACKUP_ENTRIES) {
    if (await fileExists(entry.path)) {
      const fileStat = await stat(entry.path);
      total += fileStat.size;
    }
  }
  return Math.max(total * 2, 1024 * 1024);
}

export async function assertSufficientDiskSpace(requiredBytes: number): Promise<void> {
  try {
    const fsStat = await statfs(paths.backupsDir);
    const freeBytes = fsStat.bfree * fsStat.bsize;
    if (freeBytes < requiredBytes) {
      throw new Error(
        `Insufficient disk space: need ${requiredBytes} bytes, available ${freeBytes} bytes`,
      );
    }
  } catch (error) {
    if (error instanceof Error && error.message.includes("Insufficient disk space")) {
      throw error;
    }
    logger.warn("Unable to verify disk space; continuing", {
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

export async function createBackup(previousVersion: string): Promise<BackupMetadata> {
  const response = await fetch(
    `${process.env.UPDATE_API_HEALTH_URL?.replace(/\/$/, "") ?? "http://127.0.0.1:4000"}/api/operations/internal/pre-update-backup`,
    {
      method: "POST",
      headers: { "x-updater-internal-token": process.env.UPDATER_INTERNAL_TOKEN ?? "" },
      signal: AbortSignal.timeout(30 * 60_000),
    },
  );
  if (!response.ok) {
    throw new Error(`Full pre-update backup failed (${response.status})`);
  }
  const fullDataBackupId = (
    (await response.json()) as { backup?: { backupId?: string } }
  ).backup?.backupId;
  if (!fullDataBackupId) throw new Error("Full pre-update backup returned no identifier");

  const backupId = randomUUID();
  const archivePath = backupArchiveFor(backupId);
  const tempDir = join(paths.backupsDir, `${backupId}-staging`);
  await mkdir(tempDir, { recursive: true });

  const includedFiles: string[] = [];
  const manifest: Record<string, string> = {
    backupId,
    createdAt: new Date().toISOString(),
    previousVersion,
    fullDataBackupId,
  };

  for (const entry of BACKUP_ENTRIES) {
    if (await fileExists(entry.path)) {
      const target = join(tempDir, `${entry.label}${entry.path.endsWith(".yml") ? ".yml" : ".txt"}`);
      if (entry.label === "env" || entry.label === "version" || entry.label === "deploy") {
        await copyFile(entry.path, target);
      } else {
        const content = await readFile(entry.path, "utf8");
        await writeFile(target, content, "utf8");
      }
      includedFiles.push(entry.label);
      manifest[entry.label] = target;
    } else if (entry.required) {
      throw new Error(`Required backup source missing: ${entry.path}`);
    }
  }

  await writeFile(join(tempDir, "backup-manifest.json"), JSON.stringify(manifest, null, 2));

  await tar.create(
    {
      gzip: true,
      file: archivePath,
      cwd: tempDir,
      portable: true,
    },
    await listDirFiles(tempDir),
  );

  const archiveStat = await stat(archivePath);
  await verifyBackupReadable(archivePath);

  const { rm } = await import("node:fs/promises");
  await rm(tempDir, { recursive: true, force: true });

  logger.info("Backup created", { backupId, sizeBytes: archiveStat.size });
  return {
    backupId,
    createdAt: new Date().toISOString(),
    previousVersion,
    files: includedFiles,
    archivePath,
    sizeBytes: archiveStat.size,
    fullDataBackupId,
  };
}

async function listDirFiles(dir: string): Promise<string[]> {
  const { readdir } = await import("node:fs/promises");
  return readdir(dir);
}

export async function verifyBackupReadable(archivePath: string): Promise<void> {
  const entries: string[] = [];
  await tar.list({
    file: archivePath,
    onentry: (entry) => entries.push(entry.path ?? ""),
  });
  if (entries.length === 0) {
    throw new Error(`Backup archive is empty: ${archivePath}`);
  }
}
