import { basename, isAbsolute, relative } from "node:path";

/** Reject path escape from an Orrbit-controlled root (after realpath). */
export function pathIsInsideRoot(resolvedCandidate: string, resolvedRoot: string): boolean {
  const rel = relative(resolvedRoot, resolvedCandidate);
  return Boolean(rel) && !rel.startsWith("..") && !isAbsolute(rel);
}

export function isSafeStagedSourcePath(sourcePath: string, name: string): boolean {
  if (typeof sourcePath !== "string" || !isAbsolute(sourcePath)) return false;
  if (!name || name.length > 255) return false;
  if (name.includes("/") || name.includes("\\") || name.includes("\0")) return false;
  if (basename(sourcePath).toLowerCase() !== name.toLowerCase()) return false;
  if (sourcePath.startsWith("\\\\") || sourcePath.startsWith("//")) return false;
  return true;
}
