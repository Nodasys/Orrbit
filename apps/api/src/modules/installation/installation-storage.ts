import { access, constants, mkdir, readFile, statfs, unlink, writeFile } from "node:fs/promises";
import { dirname, join, normalize, dirname as pathDirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { StorageOptionDTO, StorageTestResultDTO } from "@orrbit/shared";
import { env } from "../../config/env.js";

const apiRoot = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(apiRoot, "../../../..");
const MIN_BYTES = 512 * 1024 * 1024;

const ALLOWED_ROOTS = [
  resolve(repoRoot, "data"),
  resolve(apiRoot, "..", env.STORAGE_LOCAL_DIR),
  resolve(repoRoot, "storage"),
].map((p) => normalize(p));

function resolveAllowedPath(mode: string, customPath?: string): string {
  if (mode === "recommended") {
    return resolve(repoRoot, "data", "orrbit");
  }
  if (mode === "custom" && !customPath) {
    return resolve(repoRoot, "data", "custom");
  }
  if (!customPath) {
    throw new Error("A storage location must be selected");
  }
  const resolved = normalize(resolve(customPath));
  const allowed =
    ALLOWED_ROOTS.some(
      (root) =>
        resolved === root ||
        resolved.startsWith(`${root}${process.platform === "win32" ? "\\" : "/"}`),
    ) || resolved.startsWith(normalize(resolve(repoRoot)));
  if (!allowed) {
    throw new Error("The selected storage location is not allowed");
  }
  if (resolved.includes("..")) {
    throw new Error("Invalid storage location");
  }
  if (isAbsolute(resolved) === false && mode === "custom") {
    throw new Error("Invalid storage location");
  }
  return resolved;
}

function isAbsolute(p: string): boolean {
  return resolve(p) === normalize(p) || /^([A-Za-z]:\\|\\\\|\/)/.test(p);
}

async function inspectPath(
  targetPath: string,
): Promise<Omit<StorageOptionDTO, "id" | "label" | "mode" | "recommended">> {
  let writable = false;
  let safe = true;
  let totalBytes: number | null = null;
  let availableBytes: number | null = null;

  try {
    await mkdir(targetPath, { recursive: true });
    await access(targetPath, constants.R_OK | constants.W_OK);
    writable = true;
    const probe = join(targetPath, ".orrbit-storage-probe");
    await writeFile(probe, "ok", "utf8");
    await unlink(probe);
  } catch {
    writable = false;
  }

  try {
    const fsStat = await statfs(targetPath);
    availableBytes = fsStat.bfree * fsStat.bsize;
    totalBytes = fsStat.blocks * fsStat.bsize;
  } catch {
    safe = false;
  }

  const tmpMarkers = ["tmp", "temp", "/var/tmp"];
  if (tmpMarkers.some((m) => targetPath.toLowerCase().includes(m))) {
    safe = false;
  }

  return {
    path: targetPath,
    totalBytes,
    availableBytes,
    minimumRequiredBytes: MIN_BYTES,
    writable,
    safe,
  };
}

export async function listStorageOptions(): Promise<StorageOptionDTO[]> {
  const recommendedPath = resolve(repoRoot, "data", "orrbit");
  const recommended = await inspectPath(recommendedPath);
  const customPath = resolve(repoRoot, "data", "custom");
  const custom = await inspectPath(customPath);

  return [
    {
      id: "recommended",
      label: "Recommended location",
      mode: "recommended",
      recommended: true,
      ...recommended,
    },
    {
      id: "custom-default",
      label: "Another folder on this device",
      mode: "custom",
      recommended: false,
      ...custom,
    },
  ];
}

export async function testStorage(
  mode: string,
  customPath?: string,
): Promise<StorageTestResultDTO> {
  try {
    const target = resolveAllowedPath(mode, customPath);
    const info = await inspectPath(target);
    if (!info.writable) {
      return { ok: false, message: "Orrbit cannot write to this location" };
    }
    if (!info.safe) {
      return { ok: false, message: "The selected location is not safe for Orrbit data" };
    }
    if (info.availableBytes !== null && info.availableBytes < MIN_BYTES) {
      return { ok: false, message: "Not enough available space" };
    }
    return { ok: true, message: "Storage is ready" };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : "Storage test failed",
    };
  }
}

export async function applyStorageConfig(mode: string, customPath?: string): Promise<string> {
  const target = resolveAllowedPath(mode, customPath);
  await mkdir(target, { recursive: true });
  await mkdir(join(target, "uploads"), { recursive: true });
  await mkdir(join(target, "backups"), { recursive: true });
  const marker = join(resolve(repoRoot, "data", "installation"), "storage.json");
  await mkdir(pathDirname(marker), { recursive: true });
  await writeFile(
    marker,
    JSON.stringify({ root: target, appliedAt: new Date().toISOString() }, null, 2),
  );
  return target;
}

export function storageLabel(mode: string): string {
  if (mode === "recommended") return "Recommended location";
  if (mode === "external") return "External storage";
  return "Custom folder";
}

export async function verifyStorageAccessible(config: {
  mode: string;
  path?: string;
}): Promise<boolean> {
  const result = await testStorage(config.mode, config.path);
  return result.ok;
}

export async function readStorageMarker(): Promise<{ root: string } | null> {
  try {
    const raw = await readFile(resolve(repoRoot, "data/installation/storage.json"), "utf8");
    return JSON.parse(raw) as { root: string };
  } catch {
    return null;
  }
}
