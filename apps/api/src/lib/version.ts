import { existsSync, readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const FALLBACK_VERSION = "0.0.0-dev";

let cachedVersion: string | null = null;

function readVersionFromPackageJson(): string | null {
  const packagePath = resolve(repoRoot, "package.json");
  if (!existsSync(packagePath)) return null;
  try {
    const pkg = JSON.parse(readFileSync(packagePath, "utf8")) as { version?: string };
    return typeof pkg.version === "string" && pkg.version.trim() ? pkg.version.trim() : null;
  } catch {
    return null;
  }
}

export function getInstalledVersion(): string {
  if (cachedVersion) return cachedVersion;

  const versionPath = resolve(repoRoot, "VERSION");
  if (existsSync(versionPath)) {
    cachedVersion = readFileSync(versionPath, "utf8").trim();
    return cachedVersion;
  }

  cachedVersion = readVersionFromPackageJson() ?? FALLBACK_VERSION;
  return cachedVersion;
}

export function getBuildNumber(): number {
  const parts = getInstalledVersion().split(".");
  const patch = Number(parts[2] ?? 0);
  return Number.isFinite(patch) ? patch + 1 : 1;
}
