import { mkdir, writeFile, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";
import type { BackupTestResultDTO } from "@orrbit/shared";
import { createBackup } from "../operations/backup.service.js";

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
    const backup = await createBackup("manual", true);
    return {
      ok: true,
      message: "Encrypted PostgreSQL, storage, and configuration backup verified successfully",
      backupId: backup.backupId,
      nextScheduledAt: null,
    };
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
