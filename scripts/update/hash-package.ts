#!/usr/bin/env node
import { readFile, writeFile } from "node:fs/promises";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { pipeline } from "node:stream/promises";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, "../..");
const version = process.argv[2] ?? "0.1.1";
const archivePath = join(repoRoot, "updates", "packages", `orrbit-${version}.tar.gz`);
const manifestPath = join(repoRoot, "updates", "sample", "manifest.json");

async function computeSha256(filePath: string): Promise<string> {
  const hash = createHash("sha256");
  await pipeline(createReadStream(filePath), hash);
  return hash.digest("hex");
}

async function main(): Promise<void> {
  const sha256 = await computeSha256(archivePath);
  const manifest = JSON.parse(await readFile(manifestPath, "utf8")) as Record<string, unknown>;
  manifest.sha256 = sha256;
  const archiveStat = await import("node:fs/promises").then((fs) => fs.stat(archivePath));
  manifest.packageSizeBytes = archiveStat.size;
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  console.log(`sha256=${sha256}`);
  console.log(`packageSizeBytes=${archiveStat.size}`);
  console.log(`Updated ${manifestPath}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
