#!/usr/bin/env node
import { mkdir, readdir, stat } from "node:fs/promises";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import * as tar from "tar";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, "../..");
const sampleDir = join(repoRoot, "updates", "sample");
const outputDir = join(repoRoot, "updates", "packages");
const version = process.argv[2] ?? "0.1.1";
const archiveName = `orrbit-${version}.tar.gz`;
const archivePath = join(outputDir, archiveName);

async function listFilesRecursively(dir: string, base = dir): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await listFilesRecursively(fullPath, base)));
    } else {
      files.push(fullPath.slice(base.length + 1).replace(/\\/g, "/"));
    }
  }
  return files;
}

async function main(): Promise<void> {
  await mkdir(outputDir, { recursive: true });
  const files = await listFilesRecursively(sampleDir);
  await tar.create(
    {
      gzip: true,
      file: archivePath,
      cwd: sampleDir,
      portable: true,
    },
    files,
  );
  const archiveStat = await stat(archivePath);
  console.log(`Built ${archivePath} (${archiveStat.size} bytes)`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
