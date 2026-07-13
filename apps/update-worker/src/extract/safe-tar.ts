import { mkdir, rm } from "node:fs/promises";
import { join, normalize, resolve, sep } from "node:path";
import * as tar from "tar";
import { logger } from "../logger.js";

export class UnsafeArchiveError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnsafeArchiveError";
  }
}

function isPathInsideRoot(root: string, target: string): boolean {
  const resolvedRoot = resolve(root) + sep;
  const resolvedTarget = resolve(target);
  return resolvedTarget === resolve(root) || resolvedTarget.startsWith(resolvedRoot);
}

function validateEntryPath(entryPath: string, destinationDir: string): string {
  const normalized = normalize(entryPath).replace(/^(\.\.(\/|\\|$))+/, "");
  if (normalized.startsWith("..") || normalized.includes(`..${sep}`)) {
    throw new UnsafeArchiveError(`Path traversal detected: ${entryPath}`);
  }
  if (normalized.startsWith("/") || /^[A-Za-z]:[\\/]/.test(normalized)) {
    throw new UnsafeArchiveError(`Absolute path not allowed: ${entryPath}`);
  }
  const fullPath = resolve(destinationDir, normalized);
  if (!isPathInsideRoot(destinationDir, fullPath)) {
    throw new UnsafeArchiveError(`Entry escapes destination: ${entryPath}`);
  }
  return fullPath;
}

export async function extractTarGzSafely(
  archivePath: string,
  destinationDir: string,
): Promise<void> {
  await mkdir(destinationDir, { recursive: true });

  await tar.extract({
    file: archivePath,
    cwd: destinationDir,
    strict: true,
    filter: (path, entry) => {
      try {
        validateEntryPath(path, destinationDir);
        if ("type" in entry && (entry.type === "SymbolicLink" || entry.type === "Link")) {
          throw new UnsafeArchiveError(`Symlink not allowed: ${path}`);
        }
        return true;
      } catch (error) {
        logger.error("Rejected unsafe archive entry", {
          path,
          error: error instanceof Error ? error.message : String(error),
        });
        return false;
      }
    },
    onentry: (entry) => {
      validateEntryPath(entry.path, destinationDir);
    },
  });

  logger.info("Archive extracted safely", { archivePath, destinationDir });
}

export async function removeDirectory(path: string): Promise<void> {
  await rm(path, { recursive: true, force: true });
}

export async function createTarGz(
  sourceDir: string,
  destinationArchive: string,
  files: string[],
): Promise<void> {
  const { dirname } = await import("node:path");
  await mkdir(dirname(destinationArchive), { recursive: true });
  await tar.create(
    {
      gzip: true,
      file: destinationArchive,
      cwd: sourceDir,
      portable: true,
    },
    files,
  );
}
