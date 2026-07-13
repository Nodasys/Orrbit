import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { config, repoRoot } from "./config.js";

export const paths = {
  repoRoot,
  dataDir: config.dataDir,
  stateDir: join(config.dataDir, "state"),
  operationFile: join(config.dataDir, "state", "operation.json"),
  configFile: join(config.dataDir, "state", "config.json"),
  historyFile: join(config.dataDir, "state", "history.jsonl"),
  installedFile: join(config.dataDir, "state", "installed.json"),
  lockFile: join(config.dataDir, "lock", "update.lock"),
  downloadsDir: join(config.dataDir, "downloads"),
  stagingDir: join(config.dataDir, "staging"),
  releasesDir: join(config.dataDir, "releases"),
  backupsDir: join(config.dataDir, "backups"),
  logsDir: join(config.dataDir, "logs"),
  logFile: join(config.dataDir, "logs", "update.log"),
  currentPointerFile: join(config.dataDir, "releases", "current"),
  previousPointerFile: join(config.dataDir, "releases", "previous"),
  versionFile: join(repoRoot, "VERSION"),
  envFile: join(repoRoot, ".env"),
  deployConfigFile: join(repoRoot, "docker-compose.yml"),
  releasePublicKeyFile: join(repoRoot, "updates", "keys", "release.pub"),
  sampleManifestFile: join(repoRoot, "updates", "sample", "manifest.json"),
  packagesDir: join(repoRoot, "updates", "packages"),
} as const;

export function releaseDirFor(version: string): string {
  return join(paths.releasesDir, version);
}

export function backupArchiveFor(backupId: string): string {
  return join(paths.backupsDir, `${backupId}.tar.gz`);
}

export function downloadPathFor(operationId: string, version: string): string {
  return join(paths.downloadsDir, `${operationId}-${version}.tar.gz`);
}

export function stagingPathFor(operationId: string): string {
  return join(paths.stagingDir, operationId);
}

export async function ensureDataDirectories(): Promise<void> {
  const dirs = [
    paths.stateDir,
    join(paths.dataDir, "lock"),
    paths.downloadsDir,
    paths.stagingDir,
    paths.releasesDir,
    paths.backupsDir,
    paths.logsDir,
  ];
  await Promise.all(dirs.map((dir) => mkdir(dir, { recursive: true })));
}
