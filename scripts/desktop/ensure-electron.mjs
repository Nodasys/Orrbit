import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const repoRoot = join(import.meta.dirname, "../..");
const desktopRoot = join(repoRoot, "apps/desktop");

/** Electron's npm package no longer runs install.js itself, so path.txt stays missing until we do. */
export function electronBinaryReady(electronDir) {
  try {
    const version = JSON.parse(readFileSync(join(electronDir, "package.json"), "utf8")).version;
    const platformPath = readFileSync(join(electronDir, "path.txt"), "utf8");
    const installed = readFileSync(join(electronDir, "dist", "version"), "utf8").replace(/^v/, "");
    return installed === version && existsSync(join(electronDir, "dist", platformPath));
  } catch {
    return false;
  }
}

function electronDirFrom(packageJsonPath) {
  const require = createRequire(packageJsonPath);
  return dirname(require.resolve("electron/package.json"));
}

/** electron-vite is hoisted to the repo root, so it only sees the root Electron install. */
export function electronDirs() {
  const dirs = new Set();
  for (const packageJsonPath of [
    join(desktopRoot, "package.json"),
    join(repoRoot, "node_modules/electron-vite/package.json"),
  ]) {
    if (!existsSync(packageJsonPath)) continue;
    try {
      dirs.add(electronDirFrom(packageJsonPath));
    } catch {
      // That package cannot see electron yet.
    }
  }
  if (dirs.size === 0) {
    throw new Error("Could not find electron. Run npm install from the repo root.");
  }
  return [...dirs];
}

function ensureElectronBinary() {
  for (const electronDir of electronDirs()) {
    if (electronBinaryReady(electronDir)) continue;
    const result = spawnSync(process.execPath, [join(electronDir, "install.js")], {
      cwd: electronDir,
      stdio: "inherit",
    });
    if (result.status !== 0 || !electronBinaryReady(electronDir)) {
      process.exit(result.status || 1);
    }
  }
}

const invokedDirectly =
  process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (invokedDirectly) ensureElectronBinary();
