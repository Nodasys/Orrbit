import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assertVersionSources,
  createDesktopManifest,
  formatReleaseSummary,
  nextPatchVersion,
  parseReleaseArgs,
  validateInstallerEvidence,
  validatePublishedManifest,
} from "./release.mjs";

test("release defaults to the next patch and optional notes override the default", () => {
  assert.deepEqual(parseReleaseArgs([], "1.2.3"), {
    version: "1.2.4",
    notes: "Orrbit 1.2.4",
    help: false,
  });
  assert.deepEqual(parseReleaseArgs(["2.0.0", "New calls"], "1.2.3"), {
    version: "2.0.0",
    notes: "New calls",
    help: false,
  });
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

test("public release evidence must match the exact signed installer", () => {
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
        publicRelease: true,
      },
      expected,
    ),
  );
  assert.throws(
    () =>
      validateInstallerEvidence(
        {
          ...expected,
          authenticodeStatus: "NotSigned",
          publicRelease: false,
        },
        expected,
      ),
    /does not match/,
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
