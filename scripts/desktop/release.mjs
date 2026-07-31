#!/usr/bin/env node
import { spawn } from "node:child_process";
import { createHash, createPrivateKey, createPublicKey, createSign } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { ORRBIT_API_COMPATIBILITY_VERSION, ORRBIT_LOCAL_DATA_SCHEMA_VERSION } from "@orrbit/shared";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const desktopPackagePath = join(repoRoot, "apps", "desktop", "package.json");
const packageLockPath = join(repoRoot, "package-lock.json");
const updateConfigPath = join(repoRoot, "apps", "desktop", "resources", "update-config.json");
const validationEvidencePath = join(
  repoRoot,
  "apps",
  "desktop",
  "release",
  "windows-installer-validation.json",
);
const defaultPrivateKeyPath = join(homedir(), ".orrbit", "desktop-update-private.pem");
const semverPattern = /^(\d+)\.(\d+)\.(\d+)$/;

export function nextPatchVersion(current) {
  const match = semverPattern.exec(current);
  if (!match) throw new Error(`Invalid desktop version: ${current}`);
  return `${match[1]}.${match[2]}.${Number(match[3]) + 1}`;
}

export function parseReleaseArgs(argv, currentVersion) {
  let version = null;
  let notes = null;
  let help = false;
  const positional = [];

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--help" || argument === "-h") {
      help = true;
    } else if (argument === "--notes") {
      notes = argv[++index];
      if (!notes?.trim()) throw new Error("--notes requires text");
    } else if (argument.startsWith("-")) {
      throw new Error(`Unknown option: ${argument}`);
    } else {
      positional.push(argument);
    }
  }

  if (semverPattern.test(positional[0] ?? "")) {
    version = positional.shift();
  }
  if (!notes && positional.length > 0) notes = positional.join(" ");
  version ??= nextPatchVersion(currentVersion);
  if (!semverPattern.test(version)) throw new Error(`Invalid release version: ${version}`);
  return {
    version,
    notes: notes?.trim() ?? `Orrbit ${version}`,
    help,
  };
}

export function createDesktopManifest({
  currentVersion,
  version,
  notes,
  downloadUrl,
  sha256,
  signature,
  packageSizeBytes,
  publishedAt = new Date().toISOString(),
}) {
  return {
    product: "orrbit",
    channel: "stable",
    version,
    buildNumber: Math.floor(new Date(publishedAt).getTime() / 1_000),
    publishedAt,
    minimumSupportedVersion: currentVersion,
    supportedArchitectures: ["x64"],
    releaseNotes: notes,
    downloadUrl,
    sha256,
    signature,
    packageSizeBytes,
    mandatory: false,
    restartRequired: true,
    fullSystemRestartRequired: false,
    migrations: [],
    minimumFreeStorageBytes: 512 * 1024 * 1024,
    compatibilityVersion: ORRBIT_API_COMPATIBILITY_VERSION,
    dataCompatibilityVersion: ORRBIT_LOCAL_DATA_SCHEMA_VERSION,
    platform: "win32",
    arch: "x64",
  };
}

export function validateInstallerEvidence(evidence, expected) {
  if (
    evidence?.installer !== expected.installer ||
    evidence?.version !== expected.version ||
    evidence?.sha256 !== expected.sha256 ||
    evidence?.authenticodeStatus !== "Valid" ||
    evidence?.publicRelease !== true
  ) {
    throw new Error("Windows validation evidence does not match the signed release artifact");
  }
}

function run(command, args, options = {}) {
  return new Promise((resolveRun, reject) => {
    const child = spawn(command, args, {
      cwd: repoRoot,
      env: process.env,
      stdio: options.capture ? ["ignore", "pipe", "inherit"] : "inherit",
      windowsHide: true,
    });
    let stdout = "";
    child.stdout?.on("data", (chunk) => {
      stdout += chunk;
    });
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) resolveRun(stdout.trim());
      else reject(new Error(`${command} exited with code ${code}`));
    });
  });
}

function runNpm(args) {
  if (process.platform !== "win32") return run("npm", args);
  const npmCli = process.env.npm_execpath?.trim();
  if (!npmCli) throw new Error("Run desktop releases through npm run release");
  return run(process.execPath, [npmCli, ...args]);
}

async function sha256File(path) {
  const hash = createHash("sha256");
  await pipeline(createReadStream(path), hash);
  return hash.digest("hex");
}

function normalizedPem(value) {
  return value.replace(/\r\n/g, "\n").trim();
}

function isNewerVersion(candidate, current) {
  const left = candidate.split(".").map(Number);
  const right = current.split(".").map(Number);
  return left.some(
    (part, index) =>
      part > right[index] &&
      left.slice(0, index).every((value, previous) => value === right[previous]),
  );
}

async function publishRelease({ installerPath, manifestPath, manifest, manifestSha256 }) {
  const sshTarget = process.env.ORRBIT_RELEASE_SSH_TARGET?.trim() || "contabo";
  const remoteDir =
    process.env.ORRBIT_DESKTOP_UPDATE_REMOTE_DIR?.trim() || "/opt/orrbit/data/desktop-updates";
  if (!/^\/opt\/orrbit\/data\/[A-Za-z0-9/_-]+$/.test(remoteDir)) {
    throw new Error("ORRBIT_DESKTOP_UPDATE_REMOTE_DIR is invalid");
  }

  const installerName = basename(installerPath);
  const stagingDir = `${remoteDir}/.staging-${Date.now()}`;
  await run("ssh", [sshTarget, `install -d -m 0755 '${remoteDir}' '${stagingDir}'`]);
  try {
    await run("scp", [installerPath, manifestPath, `${sshTarget}:${stagingDir}/`]);
    await run("ssh", [
      sshTarget,
      [
        "set -eu",
        `test "$(sha256sum '${stagingDir}/${installerName}' | cut -d' ' -f1)" = '${manifest.sha256}'`,
        `test "$(sha256sum '${stagingDir}/manifest.json' | cut -d' ' -f1)" = '${manifestSha256}'`,
        `chmod 0644 '${stagingDir}/${installerName}' '${stagingDir}/manifest.json'`,
        `mv -f '${stagingDir}/${installerName}' '${remoteDir}/${installerName}'`,
        `find '${remoteDir}' -maxdepth 1 -type f -name 'Orrbit-*-win-x64.exe' -printf '%T@ %p\\n' | sort -nr | tail -n +6 | cut -d' ' -f2- | while IFS= read -r old; do rm -f -- "$old"; done`,
        `mv -f '${stagingDir}/manifest.json' '${remoteDir}/manifest.json'`,
        `rmdir '${stagingDir}'`,
      ].join(" && "),
    ]);
  } catch (error) {
    await run("ssh", [
      sshTarget,
      `rm -f '${stagingDir}/${installerName}' '${stagingDir}/manifest.json'; rmdir '${stagingDir}'`,
    ]).catch(() => undefined);
    throw error;
  }
}

async function verifyPublishedFeed(feedUrl, manifest) {
  const response = await fetch(`${feedUrl}?verify=${Date.now()}`, {
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`Published feed returned HTTP ${response.status}`);
  const published = await response.json();
  if (
    published.version !== manifest.version ||
    published.sha256 !== manifest.sha256 ||
    published.signature !== manifest.signature
  ) {
    throw new Error("Published feed does not match the release");
  }
  const installer = await fetch(manifest.downloadUrl, {
    method: "HEAD",
    signal: AbortSignal.timeout(15_000),
  });
  if (
    !installer.ok ||
    Number(installer.headers.get("content-length")) !== manifest.packageSizeBytes
  ) {
    throw new Error("Published installer could not be verified");
  }
}

function printHelp() {
  console.log(`Usage:
  npm run release
  npm run release -- 0.2.0
  npm run release -- "Corrections et améliorations"
  npm run release -- 0.2.0 "Corrections et améliorations"

The version defaults to the next patch. Release notes are optional.`);
}

export async function main(argv = process.argv.slice(2)) {
  if (process.platform !== "win32") {
    throw new Error("Public Windows releases must be built on Windows");
  }

  const desktopPackage = JSON.parse(await readFile(desktopPackagePath, "utf8"));
  const options = parseReleaseArgs(argv, desktopPackage.version);
  if (options.help) {
    printHelp();
    return;
  }
  if (!isNewerVersion(options.version, desktopPackage.version)) {
    throw new Error(`Release ${options.version} must be newer than ${desktopPackage.version}`);
  }

  const status = await run("git", ["status", "--porcelain"], { capture: true });
  if (status) throw new Error("Commit or stash local changes before releasing");

  const updateConfig = JSON.parse(await readFile(updateConfigPath, "utf8"));
  const feedUrl = String(updateConfig.feedUrl || "");
  if (!feedUrl.startsWith("https://")) {
    throw new Error("Desktop update feed is not configured with HTTPS");
  }

  const privateKeyPath =
    process.env.ORRBIT_DESKTOP_UPDATE_PRIVATE_KEY?.trim() || defaultPrivateKeyPath;
  const privateKey = createPrivateKey(await readFile(privateKeyPath, "utf8"));
  const derivedPublicKey = createPublicKey(privateKey)
    .export({ type: "spki", format: "pem" })
    .toString();
  if (normalizedPem(derivedPublicKey) !== normalizedPem(updateConfig.publicKeyPem || "")) {
    throw new Error("Desktop release private key does not match the bundled public key");
  }

  process.env.ORRBIT_PUBLIC_RELEASE = "true";
  if (!process.env.WIN_CSC_LINK && process.env.WINDOWS_CSC_LINK) {
    process.env.WIN_CSC_LINK = process.env.WINDOWS_CSC_LINK;
  }
  if (!process.env.WIN_CSC_KEY_PASSWORD && process.env.WINDOWS_CSC_KEY_PASSWORD) {
    process.env.WIN_CSC_KEY_PASSWORD = process.env.WINDOWS_CSC_KEY_PASSWORD;
  }
  await runNpm(["run", "desktop:signing-readiness"]);
  await runNpm(["run", "validate"]);
  const originalDesktopPackage = await readFile(desktopPackagePath);
  const originalPackageLock = await readFile(packageLockPath);
  const temporaryDir = await mkdtemp(join(tmpdir(), "orrbit-release-"));
  let published = false;
  try {
    await runNpm([
      "version",
      options.version,
      "--workspace",
      "@orrbit/desktop",
      "--no-git-tag-version",
    ]);
    await runNpm(["run", "dist:win", "--workspace", "@orrbit/desktop"]);

    const installerPath = join(
      repoRoot,
      "apps",
      "desktop",
      "release",
      `Orrbit-${options.version}-win-x64.exe`,
    );
    await stat(installerPath);
    await runNpm(["run", "desktop:validate-installer", "--", "-InstallerPath", installerPath]);

    const packageSizeBytes = (await stat(installerPath)).size;
    const sha256 = await sha256File(installerPath);
    const evidence = JSON.parse(await readFile(validationEvidencePath, "utf8"));
    validateInstallerEvidence(evidence, {
      installer: basename(installerPath),
      version: options.version,
      sha256,
    });

    const signer = createSign("RSA-SHA256");
    signer.update(Buffer.from(sha256, "hex"));
    signer.end();
    const signature = signer.sign(privateKey).toString("base64");
    const downloadUrl = new URL(basename(installerPath), feedUrl).toString();
    const manifest = createDesktopManifest({
      currentVersion: desktopPackage.version,
      version: options.version,
      notes: options.notes,
      downloadUrl,
      sha256,
      signature,
      packageSizeBytes,
    });
    const manifestPath = join(temporaryDir, "manifest.json");
    await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    const manifestSha256 = await sha256File(manifestPath);
    await publishRelease({
      installerPath,
      manifestPath,
      manifest,
      manifestSha256,
    });
    published = true;
    await verifyPublishedFeed(feedUrl, manifest);
  } finally {
    if (!published) {
      await writeFile(desktopPackagePath, originalDesktopPackage);
      await writeFile(packageLockPath, originalPackageLock);
    }
    await rm(temporaryDir, { recursive: true, force: true });
  }

  console.log(`Published Orrbit ${options.version}: ${feedUrl}`);
  console.log("Commit the updated desktop version files.");
}

if (import.meta.url === pathToFileURL(resolve(process.argv[1] || "")).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
