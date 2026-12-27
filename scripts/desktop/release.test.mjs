import assert from "node:assert/strict";
import { generateKeyPairSync, verify } from "node:crypto";
import { test } from "node:test";
import { canonicalJson } from "@orrbit/shared";
import {
  assertVersionSources,
  createDesktopManifest,
  formatReleaseSummary,
  nextPatchVersion,
  normalizeReleaseFile,
  parseReleaseArgs,
  parseRolloutSpec,
  signDesktopManifest,
  validateInstallerEvidence,
  validatePublishedManifest,
} from "./release.mjs";

test("release-normalized manifests use the repository LF convention", () => {
  assert.equal(
    normalizeReleaseFile('{\r\n  "version": "0.1.3"\r\n}\r\n'),
    '{\n  "version": "0.1.3"\n}\n',
  );
});

test("release defaults to the next patch and optional notes override the default", () => {
  assert.deepEqual(parseReleaseArgs([], "1.2.3"), {
    version: "1.2.4",
    notes: "Orrbit 1.2.4",
    help: false,
    channel: "stable",
    publishAll: false,
    noGithub: false,
    rollout: null,
  });
  assert.deepEqual(parseReleaseArgs(["2.0.0", "New calls"], "1.2.3"), {
    version: "2.0.0",
    notes: "New calls",
    help: false,
    channel: "stable",
    publishAll: false,
    noGithub: false,
    rollout: null,
  });
  assert.equal(parseReleaseArgs(["--channel", "development"], "1.2.3").channel, "development");
  assert.equal(parseReleaseArgs(["--publish-all"], "1.2.3").publishAll, true);
  assert.equal(parseReleaseArgs(["--skip-github"], "1.2.3").noGithub, true);
  assert.equal(parseReleaseArgs(["Fixes"], "1.2.3").notes, "Fixes");
  assert.equal(nextPatchVersion("0.9.9"), "0.9.10");
});

test("desktop manifest carries the package trust and compatibility fields", () => {
  const manifest = createDesktopManifest({
    currentVersion: "1.2.3",
    version: "1.2.4",
    notes: "Fixes",
    downloadUrl: "https://updates.example/Orrbit-1.2.4-win-x64.exe",
    sha256: "a".repeat(64),
    signature: "signed",
    packageSizeBytes: 42,
  });
  assert.equal(manifest.channel, "stable");
  assert.equal(manifest.platform, "win32");
  assert.equal(manifest.arch, "x64");
  assert.equal(manifest.minimumSupportedVersion, "1.2.3");
  assert.deepEqual(manifest.supportedArchitectures, ["x64"]);
  assert.equal(manifest.sha256, "a".repeat(64));
  assert.equal(manifest.signature, "signed");
});

test("internal manifests are channel-bound and signed over all fields", () => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const manifest = signDesktopManifest(
    createDesktopManifest({
      channel: "development",
      currentVersion: "0.1.1",
      version: "0.1.2",
      notes: "Internal",
      downloadUrl: "https://updates.example/development/Orrbit-0.1.2-win-x64.exe",
      sha256: "a".repeat(64),
      signature: "package-signature",
      packageSizeBytes: 42,
    }),
    privateKey,
  );
  assert.equal(manifest.channel, "development");
  assert.equal(
    verify(
      "RSA-SHA256",
      Buffer.from(canonicalJson(manifest, new Set(["manifestSignature"]))),
      publicKey,
      Buffer.from(manifest.manifestSignature, "base64"),
    ),
    true,
  );
  assert.equal(
    verify(
      "RSA-SHA256",
      Buffer.from(
        canonicalJson({ ...manifest, channel: "stable" }, new Set(["manifestSignature"])),
      ),
      publicKey,
      Buffer.from(manifest.manifestSignature, "base64"),
    ),
    false,
  );
});

test("certificate-free release evidence must match the exact installer", () => {
  const expected = {
    installer: "Orrbit-1.2.4-win-x64.exe",
    version: "1.2.4",
    sha256: "a".repeat(64),
  };
  assert.doesNotThrow(() =>
    validateInstallerEvidence(
      {
        ...expected,
        authenticodeStatus: "Valid",
        channel: "stable",
        authenticodeRequired: false,
        publicRelease: false,
        internalRelease: true,
      },
      expected,
    ),
  );
  assert.doesNotThrow(() =>
    validateInstallerEvidence(
      {
        ...expected,
        authenticodeStatus: "NotSigned",
        channel: "stable",
        authenticodeRequired: false,
        publicRelease: false,
        internalRelease: true,
      },
      expected,
    ),
  );
  assert.doesNotThrow(() =>
    validateInstallerEvidence(
      {
        ...expected,
        authenticodeStatus: "NotSigned",
        channel: "development",
        authenticodeRequired: false,
        publicRelease: false,
        internalRelease: true,
      },
      expected,
      "development",
    ),
  );
});

test("desktop release requires synchronized versions and an exact public manifest", () => {
  assert.equal(
    assertVersionSources({
      rootPackage: "0.1.0",
      desktopPackage: "0.1.0",
      versionFile: "0.1.0",
    }),
    "0.1.0",
  );
  assert.throws(
    () =>
      assertVersionSources({
        rootPackage: "0.1.0",
        desktopPackage: "0.1.1",
        versionFile: "0.1.0",
      }),
    /version sources disagree/,
  );
  const manifest = { version: "0.1.1", sha256: "a".repeat(64) };
  assert.doesNotThrow(() => validatePublishedManifest({ ...manifest }, manifest));
  assert.throws(
    () => validatePublishedManifest({ ...manifest, version: "0.1.2" }, manifest),
    /does not exactly match/,
  );
});

test("release summary never collapses independent completion gates", () => {
  const summary = formatReleaseSummary({
    codeMerged: true,
    backendDeployed: "not changed",
    installerBuilt: true,
    installerSigned: false,
    manifestPublished: false,
    publicFeedVerified: false,
    oldVersionUpdateVerified: false,
    githubReleaseCreated: false,
  });
  assert.match(summary, /Code merged: yes/);
  assert.match(summary, /Desktop installer signed: no/);
  assert.match(summary, /Old-version in-app update verified: no/);
});

test("rollout plans grow to everyone and are signed with the manifest", () => {
  const startedAt = "2026-12-27T12:00:00.000Z";
  assert.deepEqual(parseRolloutSpec("50:6,25:0,100:24", startedAt), {
    startedAt,
    stages: [
      { afterHours: 0, percent: 25 },
      { afterHours: 6, percent: 50 },
      { afterHours: 24, percent: 100 },
    ],
  });
  assert.equal(parseRolloutSpec("100", startedAt), null);
  assert.throws(() => parseRolloutSpec("25:0,50:6", startedAt), /100%/);
  assert.throws(() => parseRolloutSpec("50:0,25:6,100:24", startedAt), /lower/);
  assert.throws(() => parseRolloutSpec("abc", startedAt), /Invalid/);
  assert.equal(parseReleaseArgs(["--rollout", "10:0,100:48"], "1.2.3").rollout, "10:0,100:48");

  const rollout = parseRolloutSpec("25:0,100:24", startedAt);
  const manifest = createDesktopManifest({
    currentVersion: "1.2.3",
    version: "1.2.4",
    notes: "x",
    downloadUrl: "https://example.invalid/a.exe",
    sha256: "a".repeat(64),
    signature: "sig",
    packageSizeBytes: 10,
    rollout,
  });
  assert.deepEqual(manifest.rollout, rollout);
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const signed = signDesktopManifest(manifest, privateKey);
  const tampered = {
    ...signed,
    rollout: { ...rollout, stages: [{ afterHours: 0, percent: 100 }] },
  };
  const payload = (value) =>
    Buffer.from(canonicalJson(value, new Set(["manifestSignature"])), "utf8");
  const signature = Buffer.from(signed.manifestSignature, "base64");
  assert.equal(verify("RSA-SHA256", payload(signed), publicKey, signature), true);
  assert.equal(verify("RSA-SHA256", payload(tampered), publicKey, signature), false);
  assert.equal(
    "rollout" in createDesktopManifest({ currentVersion: "1.2.3", version: "1.2.4" }),
    false,
  );
});
