import { mkdir, writeFile, readFile, copyFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";
import * as tar from "tar";
import type { BackupTestResultDTO } from "@orrbit/shared";
import { readStorageMarker } from "./installation-storage.js";

const apiRoot = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(apiRoot, "../../../..");

export async function applyStartupConfig(config: {
  startAutomatically: boolean;
  openAutomatically: boolean;
  launchFullscreen: boolean;
  keepRunning: boolean;
}): Promise<void> {
  const markerDir = join(repoRoot, "data", "installation");
  await mkdir(markerDir, { recursive: true });
  await writeFile(join(markerDir, "startup.json"), JSON.stringify({ ...config, appliedAt: new Date().toISOString() }, null, 2));

  const systemdDir = join(markerDir, "systemd");
  await mkdir(systemdDir, { recursive: true });
  if (config.startAutomatically) {
    await writeFile(
      join(systemdDir, "orrbit-autostart.service"),
      `[Unit]
Description=Orrbit autostart
After=network-online.target

[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=/bin/true

[Install]
WantedBy=multi-user.target
`,
    );
  }
}

function nextBackupAt(frequency: string, backupTime: string, timeZone: string): string | null {
  if (frequency === "manual") return null;
  const [hour, minute] = backupTime.split(":").map(Number);
  const now = new Date();
  const next = new Date(now);
  next.setHours(hour ?? 0, minute ?? 0, 0, 0);
  if (next <= now) next.setDate(next.getDate() + (frequency === "weekly" ? 7 : 1));
  return next.toISOString();
}

export async function applyBackupConfig(config: {
  automaticBackups: boolean;
  frequency: string;
  backupTime: string;
  location: string;
  customLocation?: string;
  retentionCount: number;
  timeZone: string;
}): Promise<{ nextScheduledAt: string | null }> {
  const markerDir = join(repoRoot, "data", "installation");
  await mkdir(markerDir, { recursive: true });
  const nextScheduledAt = config.automaticBackups
    ? nextBackupAt(config.frequency, config.backupTime, config.timeZone)
    : null;
  await writeFile(
    join(markerDir, "backup-schedule.json"),
    JSON.stringify({ ...config, nextScheduledAt, appliedAt: new Date().toISOString() }, null, 2),
  );
  return { nextScheduledAt };
}

export async function runTestBackup(): Promise<BackupTestResultDTO> {
  try {
    const storage = await readStorageMarker();
    const backupRoot = storage?.root
      ? join(storage.root, "backups")
      : join(repoRoot, "data", "orrbit", "backups");
    await mkdir(backupRoot, { recursive: true });
    const backupId = `setup-${Date.now()}`;
    const staging = join(backupRoot, `${backupId}-staging`);
    await mkdir(staging, { recursive: true });
    const versionFile = join(repoRoot, "VERSION");
    try {
      await copyFile(versionFile, join(staging, "version.txt"));
    } catch {
      await writeFile(join(staging, "version.txt"), "0.0.0\n");
    }
    await writeFile(
      join(staging, "backup-manifest.json"),
      JSON.stringify({ backupId, createdAt: new Date().toISOString(), source: "installation-test" }),
    );
    const archivePath = join(backupRoot, `${backupId}.tar.gz`);
    await tar.create({ gzip: true, file: archivePath, cwd: staging, portable: true }, [
      "version.txt",
      "backup-manifest.json",
    ]);
    return { ok: true, message: "Test backup completed successfully", backupId, nextScheduledAt: null };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : "Test backup failed",
      backupId: null,
      nextScheduledAt: null,
    };
  }
}

export async function applyInstancePreferences(config: {
  language: string;
  timeZone: string;
  dateFormat: string;
  timeFormat: string;
}): Promise<void> {
  const markerDir = join(repoRoot, "data", "installation");
  await mkdir(markerDir, { recursive: true });
  await writeFile(join(markerDir, "instance-preferences.json"), JSON.stringify({ ...config, appliedAt: new Date().toISOString() }, null, 2));
}

export async function readBackupSchedule(): Promise<{ nextScheduledAt: string | null } | null> {
  try {
    const raw = await readFile(join(repoRoot, "data/installation/backup-schedule.json"), "utf8");
    const parsed = JSON.parse(raw) as { nextScheduledAt?: string | null };
    return { nextScheduledAt: parsed.nextScheduledAt ?? null };
  } catch {
    return null;
  }
}
