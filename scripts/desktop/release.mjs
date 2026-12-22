#!/usr/bin/env node
import { spawn } from "node:child_process";
import { createHash, createPrivateKey, createPublicKey, createSign } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  canonicalJson,
  ORRBIT_API_COMPATIBILITY_VERSION,
  ORRBIT_LOCAL_DATA_SCHEMA_VERSION,
} from "@orrbit/shared";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const rootPackagePath = join(repoRoot, "package.json");
const desktopPackagePath = join(repoRoot, "apps", "desktop", "package.json");
const packageLockPath = join(repoRoot, "package-lock.json");
const versionPath = join(repoRoot, "VERSION");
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

const releaseSummary = {
  codeMerged: false,
  backendDeployed: "not changed",
  installerBuilt: false,
  installerSigned: false,
  manifestPublished: false,
  publicFeedVerified: false,
  oldVersionUpdateVerified: false,
  githubReleaseCreated: false,
};

export function nextPatchVersion(current) {
  const match = semverPattern.exec(current);
  if (!match) throw new Error(`Invalid desktop version: ${current}`);
  return `${match[1]}.${match[2]}.${Number(match[3]) + 1}`;
}

export function normalizeReleaseFile(value) {
  return value.replace(/\r\n?/g, "\n");
}

export function parseReleaseArgs(argv, currentVersion) {
  let version = null;
  let notes = null;
  let help = false;
  let channel = "stable";
  let publishAll = false;
  let noGithub = false;
  const positional = [];

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--help" || argument === "-h") {
      help = true;
    } else if (argument === "--notes") {
      notes = argv[++index];
      if (!notes?.trim()) throw new Error("--notes requires text");
    } else if (argument === "--channel") {
      channel = argv[++index];
      if (!["stable", "development"].includes(channel)) {
        throw new Error("--channel must be stable or development");
      }
    } else if (argument === "--publish-all") {
      publishAll = true;
    } else if (argument === "--skip-github" || argument === "--no-github") {
      // Prefer --skip-github: npm swallows unknown --no-* configs before they reach the script.
      noGithub = true;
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
    channel,
    publishAll,
    noGithub,
  };
}

export function assertVersionSources(versions) {
  const values = Object.values(versions);
  if (values.some((version) => !semverPattern.test(version)) || new Set(values).size !== 1) {
    throw new Error(
      `Release version sources disagree: ${Object.entries(versions)
        .map(([name, version]) => `${name}=${version}`)
        .join(", ")}`,
    );
  }
  return values[0];
}

export function validatePublishedManifest(published, expected) {
  if (JSON.stringify(published) !== JSON.stringify(expected)) {
    throw new Error("Published manifest does not exactly match the generated release manifest");
  }
}

export function formatReleaseSummary(summary = releaseSummary) {
  const display = (value) => (typeof value === "boolean" ? (value ? "yes" : "no") : value);
  return [
    "Release summary",
    `Code merged: ${display(summary.codeMerged)}`,
    `Backend deployed: ${display(summary.backendDeployed)}`,
    `Desktop installer built: ${display(summary.installerBuilt)}`,
    `Desktop installer signed: ${display(summary.installerSigned)}`,
    `Desktop manifest published: ${display(summary.manifestPublished)}`,
    `Public feed verified: ${display(summary.publicFeedVerified)}`,
    `Old-version in-app update verified: ${display(summary.oldVersionUpdateVerified)}`,
    `GitHub Release created: ${display(summary.githubReleaseCreated)}`,
  ].join("\n");
}

export function createDesktopManifest({
  channel = "stable",
  currentVersion,
  version,
  notes,
  downloadUrl,
  sha256,
  signature,
  packageSizeBytes,
  minimumSupportedVersion = currentVersion,
  publishedAt = new Date().toISOString(),
}) {
  return {
    product: "orrbit",
    channel,
    version,
    buildNumber: Math.floor(new Date(publishedAt).getTime() / 1_000),
    publishedAt,
    minimumSupportedVersion,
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

export function signDesktopManifest(manifest, privateKey) {
  const signer = createSign("RSA-SHA256");
  signer.update(canonicalJson(manifest, new Set(["manifestSignature"])), "utf8");
  signer.end();
  return { ...manifest, manifestSignature: signer.sign(privateKey).toString("base64") };
}

export function validateInstallerEvidence(evidence, expected, channel = "stable") {
  const authenticodeValid = ["NotSigned", "Valid"].includes(evidence?.authenticodeStatus);
  if (
    evidence?.installer !== expected.installer ||
    evidence?.version !== expected.version ||
    evidence?.sha256 !== expected.sha256 ||
    !authenticodeValid ||
    evidence?.channel !== channel ||
    evidence?.authenticodeRequired !== false ||
    evidence?.publicRelease !== false ||
    evidence?.internalRelease !== true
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

async function publishRelease({
  channel,
  installerPath,
  evidencePath,
  manifestPath,
  manifest,
  manifestSha256,
  evidenceSha256,
}) {
  const sshTarget = process.env.ORRBIT_RELEASE_SSH_TARGET?.trim() || "contabo";
  const remoteDir =
    process.env.ORRBIT_DESKTOP_UPDATE_REMOTE_DIR?.trim() || "/opt/orrbit/data/desktop-updates";
  if (!/^\/opt\/orrbit\/data\/[A-Za-z0-9/_-]+$/.test(remoteDir)) {
    throw new Error("ORRBIT_DESKTOP_UPDATE_REMOTE_DIR is invalid");
  }
  const channelDir = `${remoteDir}/${channel}`;

  const installerName = basename(installerPath);
  const evidenceName = basename(evidencePath);
  if (!/^Orrbit-\d+\.\d+\.\d+-win-x64\.exe$/.test(installerName)) {
    throw new Error("Desktop installer filename is invalid");
  }
  if (evidenceName !== "windows-installer-validation.json") {
    throw new Error("Windows validation evidence filename is invalid");
  }
  const stagingDir = `${channelDir}/.staging-${Date.now()}`;
  await run("ssh", [
    sshTarget,
    `install -d -m 0755 '${remoteDir}' '${channelDir}' '${stagingDir}'`,
  ]);
  try {
    await run("scp", [installerPath, evidencePath, manifestPath, `${sshTarget}:${stagingDir}/`]);
    await run("ssh", [
      sshTarget,
      [
        "set -eu",
        `test "$(docker inspect -f '{{range .Mounts}}{{if eq .Destination \"/srv/desktop-updates\"}}{{.Source}}{{end}}{{end}}' orrbit-caddy)" = '${remoteDir}'`,
        `test "$(sha256sum '${stagingDir}/${installerName}' | cut -d' ' -f1)" = '${manifest.sha256}'`,
        `test "$(sha256sum '${stagingDir}/manifest.json' | cut -d' ' -f1)" = '${manifestSha256}'`,
        `test "$(sha256sum '${stagingDir}/${evidenceName}' | cut -d' ' -f1)" = '${evidenceSha256}'`,
        `chmod 0644 '${stagingDir}/${installerName}' '${stagingDir}/${evidenceName}' '${stagingDir}/manifest.json'`,
        `if test -e '${channelDir}/${installerName}'; then test "$(sha256sum '${channelDir}/${installerName}' | cut -d' ' -f1)" = '${manifest.sha256}' && rm -f '${stagingDir}/${installerName}'; else mv '${stagingDir}/${installerName}' '${channelDir}/${installerName}'; fi`,
        `mv -f '${stagingDir}/${evidenceName}' '${channelDir}/${evidenceName}'`,
        `docker exec orrbit-caddy test -r '/srv/desktop-updates/${channel}/${installerName}'`,
        `docker exec orrbit-caddy test -r '/srv/desktop-updates/${channel}/${evidenceName}'`,
        `mv -f '${stagingDir}/manifest.json' '${channelDir}/manifest.json'`,
        channel === "stable"
          ? `cp '${channelDir}/manifest.json' '${remoteDir}/manifest.json.tmp' && mv -f '${remoteDir}/manifest.json.tmp' '${remoteDir}/manifest.json'`
          : "true",
        `docker exec orrbit-caddy test -r '/srv/desktop-updates/${channel}/manifest.json'`,
        `find '${channelDir}' -maxdepth 1 -type f -name 'Orrbit-*-win-x64.exe' -printf '%T@ %p\\n' | sort -nr | tail -n +6 | cut -d' ' -f2- | while IFS= read -r old; do rm -f -- "$old"; done`,
        `rmdir '${stagingDir}'`,
      ].join(" && "),
    ]);
  } catch (error) {
    await run("ssh", [
      sshTarget,
      `rm -f '${stagingDir}/${installerName}' '${stagingDir}/${evidenceName}' '${stagingDir}/manifest.json'; rmdir '${stagingDir}'`,
    ]).catch(() => undefined);
    throw error;
  }
}

async function verifyPublishedFeed({ feedUrl, manifest, manifestSha256, evidenceSha256 }) {
  const response = await fetch(`${feedUrl}?verify=${Date.now()}`, {
    headers: { "Accept-Encoding": "identity" },
    signal: AbortSignal.timeout(15_000),
  });
  if (response.status !== 200) throw new Error(`Published feed returned HTTP ${response.status}`);
  if (!response.headers.get("content-type")?.includes("application/json")) {
    throw new Error("Published feed Content-Type is not JSON");
  }
  if (!response.headers.get("cache-control")?.includes("no-store")) {
    throw new Error("Published feed is missing Cache-Control: no-store");
  }
  const manifestText = await response.text();
  if (createHash("sha256").update(manifestText).digest("hex") !== manifestSha256) {
    throw new Error("Public manifest SHA-256 differs from the generated manifest");
  }
  validatePublishedManifest(JSON.parse(manifestText), manifest);

  const evidenceUrl = new URL("windows-installer-validation.json", feedUrl).toString();
  const evidenceResponse = await fetch(evidenceUrl, {
    headers: { "Accept-Encoding": "identity" },
    signal: AbortSignal.timeout(15_000),
  });
  if (evidenceResponse.status !== 200) {
    throw new Error(`Published validation evidence returned HTTP ${evidenceResponse.status}`);
  }
  const evidenceBytes = Buffer.from(await evidenceResponse.arrayBuffer());
  if (createHash("sha256").update(evidenceBytes).digest("hex") !== evidenceSha256) {
    throw new Error("Public validation evidence SHA-256 differs from the local evidence");
  }

  const installer = await fetch(manifest.downloadUrl, {
    method: "HEAD",
    headers: { "Accept-Encoding": "identity" },
    signal: AbortSignal.timeout(15_000),
  });
  if (
    installer.status !== 200 ||
    Number(installer.headers.get("content-length")) !== manifest.packageSizeBytes
  ) {
    throw new Error("Published installer could not be verified");
  }

  const download = await fetch(manifest.downloadUrl, {
    headers: { "Accept-Encoding": "identity" },
    signal: AbortSignal.timeout(5 * 60_000),
  });
  if (download.status !== 200 || !download.body) {
    throw new Error(`Published installer download returned HTTP ${download.status}`);
  }
  const hash = createHash("sha256");
  let bytes = 0;
  for await (const chunk of Readable.fromWeb(download.body)) {
    bytes += chunk.length;
    hash.update(chunk);
  }
  if (bytes !== manifest.packageSizeBytes || hash.digest("hex") !== manifest.sha256) {
    throw new Error("Public installer size or SHA-256 differs from the signed installer");
  }
}

async function prepareGithubRelease(version, { noGithub = false } = {}) {
  const branch = await run("git", ["branch", "--show-current"], { capture: true });
  await run("git", ["fetch", "origin", branch, "--tags", "--quiet"]);
  const remoteHead = await run("git", ["rev-parse", `origin/${branch}`], { capture: true });
  const localHead = await run("git", ["rev-parse", "HEAD"], { capture: true });
  if (remoteHead !== localHead) {
    throw new Error(`Local ${branch} must exactly match origin/${branch}`);
  }
  const tag = `v${version}`;
  const tagExists = await run("git", ["rev-parse", "--verify", `refs/tags/${tag}`], {
    capture: true,
  }).then(
    () => true,
    () => false,
  );
  if (tagExists) throw new Error(`Git tag ${tag} already exists`);
  if (!noGithub) await run("gh", ["auth", "status"]);
  return branch;
}

async function createGithubRelease({
  channel,
  branch,
  version,
  notes,
  installerPath,
  evidencePath,
  installerSha256,
  evidenceSha256,
  temporaryDir,
}) {
  const tag = `v${version}`;
  const internal = true;
  const title = internal
    ? `Orrbit ${version} Internal${version === "0.1.1" ? " Bootstrap" : ""}`
    : `Orrbit ${version}`;
  const notesPath = join(temporaryDir, "github-release-notes.md");
  await writeFile(
    notesPath,
    `${notes}\n\n${internal ? "Internal unsigned build. Publisher identity is not publicly verified. Package integrity is verified by Orrbit's signed manifest and SHA-256.\n\n" : ""}Windows x64 installer SHA-256: \`${installerSha256}\`\n`,
  );

  await run("git", ["push", "origin", branch]);
  releaseSummary.codeMerged = true;
  await run("git", ["tag", "-a", tag, "-m", title]);
  await run("git", ["push", "origin", tag]);
  const releaseArgs = [
    "release",
    "create",
    tag,
    installerPath,
    evidencePath,
    "--repo",
    "Nodasys/Orrbit",
    "--title",
    title,
    "--notes-file",
    notesPath,
    "--verify-tag",
  ];
  if (internal) releaseArgs.push("--prerelease");
  await run("gh", releaseArgs);

  const release = JSON.parse(
    await run(
      "gh",
      [
        "release",
        "view",
        tag,
        "--repo",
        "Nodasys/Orrbit",
        "--json",
        "tagName,name,isDraft,isPrerelease,assets",
      ],
      { capture: true },
    ),
  );
  const assets = new Map(release.assets.map((asset) => [asset.name, asset]));
  const installer = assets.get(basename(installerPath));
  const evidence = assets.get(basename(evidencePath));
  if (
    release.tagName !== tag ||
    release.name !== title ||
    release.isDraft ||
    release.isPrerelease !== internal ||
    installer?.digest !== `sha256:${installerSha256}` ||
    evidence?.digest !== `sha256:${evidenceSha256}`
  ) {
    throw new Error("GitHub Release does not contain the exact validated release artifacts");
  }
  releaseSummary.githubReleaseCreated = true;
}

function printHelp() {
  console.log(`Usage:
  npm run release:stable -- 0.2.0 "Release notes"
  npm run release:internal -- 0.2.0 "Internal release notes"
  npm run release:all -- 0.2.0 "Certificate-free release notes"
  npm run release:stable -- --skip-github 0.2.0 "VPS feed only"

The version defaults to the next patch. Release notes are optional.
--skip-github publishes the update feed and pushes the version commit without a Git tag or GitHub Release.
ORRBIT_RELEASE_SKIP_GITHUB=1 has the same effect (safer through npm than --no-github).`);
}

export async function main(argv = process.argv.slice(2)) {
  if (process.platform !== "win32") {
    throw new Error("Windows desktop releases must be built on Windows");
  }

  Object.assign(releaseSummary, {
    codeMerged: false,
    backendDeployed: "not changed (desktop-only release)",
    installerBuilt: false,
    installerSigned: false,
    manifestPublished: false,
    publicFeedVerified: false,
    oldVersionUpdateVerified: false,
    githubReleaseCreated: false,
  });

  const rootPackage = JSON.parse(await readFile(rootPackagePath, "utf8"));
  const desktopPackage = JSON.parse(await readFile(desktopPackagePath, "utf8"));
  const currentVersion = assertVersionSources({
    rootPackage: rootPackage.version,
    desktopPackage: desktopPackage.version,
    versionFile: (await readFile(versionPath, "utf8")).trim(),
  });
  const options = parseReleaseArgs(argv, currentVersion);
  if (process.env.ORRBIT_RELEASE_SKIP_GITHUB === "1") options.noGithub = true;
  if (options.help) {
    printHelp();
    return;
  }
  if (!isNewerVersion(options.version, currentVersion)) {
    throw new Error(`Release ${options.version} must be newer than ${currentVersion}`);
  }

  const status = await run("git", ["status", "--porcelain"], { capture: true });
  if (status) throw new Error("Commit or stash local changes before releasing");

  const updateConfig = JSON.parse(await readFile(updateConfigPath, "utf8"));
  const feedUrl = String(updateConfig.feeds?.[options.channel] || updateConfig.feedUrl || "");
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

  process.env.ORRBIT_PUBLIC_RELEASE = "false";
  process.env.CSC_IDENTITY_AUTO_DISCOVERY = "false";
  delete process.env.WIN_CSC_LINK;
  delete process.env.WINDOWS_CSC_LINK;
  delete process.env.CSC_LINK;
  delete process.env.WIN_CSC_KEY_PASSWORD;
  delete process.env.WINDOWS_CSC_KEY_PASSWORD;
  delete process.env.CSC_KEY_PASSWORD;
  const originalHead = await run("git", ["rev-parse", "HEAD"], { capture: true });
  const originalRootPackage = await readFile(rootPackagePath);
  const originalDesktopPackage = await readFile(desktopPackagePath);
  const originalPackageLock = await readFile(packageLockPath);
  const originalVersion = await readFile(versionPath);
  const temporaryDir = await mkdtemp(join(tmpdir(), "orrbit-release-"));
  let versionCommitted = false;
  try {
    await runNpm(["run", "desktop:signing-readiness"]);
    const branch = await prepareGithubRelease(options.version, { noGithub: options.noGithub });
    await runNpm(["ci"]);
    await runNpm(["version", options.version, "--no-git-tag-version", "--ignore-scripts"]);
    await runNpm([
      "version",
      options.version,
      "--workspace",
      "@orrbit/desktop",
      "--no-git-tag-version",
      "--ignore-scripts",
    ]);
    for (const path of [rootPackagePath, desktopPackagePath, packageLockPath]) {
      await writeFile(path, normalizeReleaseFile(await readFile(path, "utf8")));
    }
    await writeFile(versionPath, `${options.version}\n`);
    assertVersionSources({
      rootPackage: JSON.parse(await readFile(rootPackagePath, "utf8")).version,
      desktopPackage: JSON.parse(await readFile(desktopPackagePath, "utf8")).version,
      versionFile: (await readFile(versionPath, "utf8")).trim(),
    });

    await runNpm(["run", "validate"]);
    // Releases always ship the native helpers.
    process.env.ORRBIT_REQUIRE_NATIVE = "1";
    await runNpm(["run", "dist:win", "--workspace", "@orrbit/desktop"]);

    const installerPath = join(
      repoRoot,
      "apps",
      "desktop",
      "release",
      `Orrbit-${options.version}-win-x64.exe`,
    );
    await stat(installerPath);
    releaseSummary.installerBuilt = true;
    await runNpm([
      "run",
      "desktop:validate-installer:sandbox",
      "--",
      "-InstallerPath",
      installerPath,
      "-Channel",
      options.channel,
    ]);

    const packageSizeBytes = (await stat(installerPath)).size;
    if (packageSizeBytes === 0) throw new Error("Built Windows installer is empty");
    const sha256 = await sha256File(installerPath);
    const evidence = JSON.parse(await readFile(validationEvidencePath, "utf8"));
    validateInstallerEvidence(
      evidence,
      {
        installer: basename(installerPath),
        version: options.version,
        sha256,
      },
      options.channel,
    );
    releaseSummary.installerSigned = evidence.authenticodeStatus === "Valid";

    const signer = createSign("RSA-SHA256");
    signer.update(Buffer.from(sha256, "hex"));
    signer.end();
    const signature = signer.sign(privateKey).toString("base64");
    const releaseChannels = options.publishAll
      ? ["stable", "beta", "development"]
      : [options.channel];
    const channelArtifacts = [];
    for (const channel of releaseChannels) {
      const channelFeedUrl = String(updateConfig.feeds?.[channel] || "");
      if (!channelFeedUrl.startsWith("https://")) {
        throw new Error(`Desktop ${channel} update feed is not configured with HTTPS`);
      }
      const channelDir = join(temporaryDir, channel);
      await mkdir(channelDir, { recursive: true });
      const channelEvidencePath =
        channel === options.channel
          ? validationEvidencePath
          : join(channelDir, "windows-installer-validation.json");
      if (channelEvidencePath !== validationEvidencePath) {
        await writeFile(
          channelEvidencePath,
          `${JSON.stringify(
            {
              ...evidence,
              channel,
              authenticodeRequired: false,
              publicRelease: false,
              internalRelease: true,
              publisherNotice:
                "Publisher identity is not publicly verified. Package integrity is verified by Orrbit's signed manifest and SHA-256.",
            },
            null,
            2,
          )}\n`,
        );
      }
      validateInstallerEvidence(
        JSON.parse(await readFile(channelEvidencePath, "utf8")),
        { installer: basename(installerPath), version: options.version, sha256 },
        channel,
      );
      const manifest = signDesktopManifest(
        createDesktopManifest({
          channel,
          currentVersion,
          version: options.version,
          notes: options.notes,
          downloadUrl: new URL(basename(installerPath), channelFeedUrl).toString(),
          sha256,
          signature,
          packageSizeBytes,
          minimumSupportedVersion: process.env.ORRBIT_MIN_SUPPORTED_VERSION || "0.1.0",
        }),
        privateKey,
      );
      const manifestPath = join(channelDir, "manifest.json");
      await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
      channelArtifacts.push({
        channel,
        feedUrl: channelFeedUrl,
        evidencePath: channelEvidencePath,
        evidenceSha256: await sha256File(channelEvidencePath),
        manifest,
        manifestPath,
        manifestSha256: await sha256File(manifestPath),
      });
    }

    await run("git", [
      "add",
      "package.json",
      "apps/desktop/package.json",
      "package-lock.json",
      "VERSION",
    ]);
    await run("git", ["commit", "-m", `Release Orrbit ${options.version}`]);
    versionCommitted = true;

    for (const artifact of channelArtifacts) {
      await publishRelease({
        channel: artifact.channel,
        installerPath,
        evidencePath: artifact.evidencePath,
        manifestPath: artifact.manifestPath,
        manifest: artifact.manifest,
        manifestSha256: artifact.manifestSha256,
        evidenceSha256: artifact.evidenceSha256,
      });
    }
    releaseSummary.manifestPublished = true;
    for (const artifact of channelArtifacts) {
      await verifyPublishedFeed({
        feedUrl: artifact.feedUrl,
        manifest: artifact.manifest,
        manifestSha256: artifact.manifestSha256,
        evidenceSha256: artifact.evidenceSha256,
      });
    }
    releaseSummary.publicFeedVerified = true;
    const primaryArtifact = channelArtifacts.find(
      (artifact) => artifact.channel === options.channel,
    );
    if (!primaryArtifact) throw new Error("Primary release channel was not generated");
    if (options.noGithub) {
      await run("git", ["push", "origin", branch]);
      releaseSummary.codeMerged = true;
    } else {
      await createGithubRelease({
        channel: options.channel,
        branch,
        version: options.version,
        notes: options.notes,
        installerPath,
        evidencePath: validationEvidencePath,
        installerSha256: sha256,
        evidenceSha256: primaryArtifact.evidenceSha256,
        temporaryDir,
      });
    }
  } finally {
    if (!releaseSummary.manifestPublished) {
      if (versionCommitted) {
        await run("git", ["reset", "--mixed", originalHead]);
      }
      await writeFile(rootPackagePath, originalRootPackage);
      await writeFile(desktopPackagePath, originalDesktopPackage);
      await writeFile(packageLockPath, originalPackageLock);
      await writeFile(versionPath, originalVersion);
    }
    await rm(temporaryDir, { recursive: true, force: true });
    console.log(formatReleaseSummary());
  }

  console.log(`Published and archived Orrbit desktop artifacts ${options.version}.`);
  console.log("The old-version in-app update acceptance test is still required.");
}

if (import.meta.url === pathToFileURL(resolve(process.argv[1] || "")).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
