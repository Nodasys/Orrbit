import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");

let cachedVersion: string | null = null;

export function getInstalledVersion(): string {
  if (cachedVersion) return cachedVersion;
  const versionPath = resolve(repoRoot, "VERSION");
  cachedVersion = readFileSync(versionPath, "utf8").trim();
  return cachedVersion;
}

export function getBuildNumber(): number {
  const parts = getInstalledVersion().split(".");
  const patch = Number(parts[2] ?? 0);
  return Number.isFinite(patch) ? patch + 1 : 1;
}
