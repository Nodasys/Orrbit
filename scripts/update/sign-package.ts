#!/usr/bin/env node
import { readFile, writeFile } from "node:fs/promises";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createSign, createPrivateKey } from "node:crypto";
import { createReadStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import { createHash } from "node:crypto";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, "../..");
const version = process.argv[2] ?? "0.1.1";
const keyArgIndex = process.argv.indexOf("--key");
const keyPath = keyArgIndex >= 0 ? process.argv[keyArgIndex + 1] : null;

const archivePath = join(repoRoot, "updates", "packages", `orrbit-${version}.tar.gz`);
const manifestPath = join(repoRoot, "updates", "sample", "manifest.json");

async function computeSha256(filePath: string): Promise<string> {
  const hash = createHash("sha256");
  await pipeline(createReadStream(filePath), hash);
  return hash.digest("hex");
}

async function main(): Promise<void> {
  if (!keyPath) {
    console.error("Usage: sign-package.ts <version> --key /path/to/release.key");
    process.exit(1);
  }

  const digest = await computeSha256(archivePath);
  const privateKeyPem = await readFile(keyPath, "utf8");
  const privateKey = createPrivateKey(privateKeyPem);
  const signature = createSign("ed25519").update(digest).sign(privateKey);

  const manifest = JSON.parse(await readFile(manifestPath, "utf8")) as Record<string, unknown>;
  manifest.signature = {
    algorithm: "ed25519",
    publicKeyId: "release-dev",
    value: signature.toString("base64"),
  };
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  console.log(`Signed manifest for ${version}`);
  console.log(`sha256=${digest}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
