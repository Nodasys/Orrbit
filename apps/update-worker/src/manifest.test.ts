import { test } from "node:test";
import assert from "node:assert/strict";
import { updateManifestSchema } from "@orrbit/shared";

test("updateManifestSchema rejects invalid checksum", () => {
  const result = updateManifestSchema.safeParse({
    product: "orrbit",
    channel: "stable",
    version: "0.1.1",
    buildNumber: 1,
    publishedAt: "2026-07-13T08:00:00.000Z",
    minimumSupportedVersion: "0.1.0",
    supportedArchitectures: ["arm64"],
    downloadUrl: "http://127.0.0.1:4099/packages/orrbit-0.1.1.tar.gz",
    packageSizeBytes: 100,
    sha256: "not-a-valid-hash",
    releaseNotes: "Test",
  });
  assert.equal(result.success, false);
});

test("updateManifestSchema accepts a valid manifest", () => {
  const result = updateManifestSchema.safeParse({
    product: "orrbit",
    channel: "stable",
    version: "0.1.1",
    buildNumber: 1,
    publishedAt: "2026-07-13T08:00:00.000Z",
    minimumSupportedVersion: "0.1.0",
    supportedArchitectures: ["arm64", "amd64"],
    downloadUrl: "http://127.0.0.1:4099/packages/orrbit-0.1.1.tar.gz",
    packageSizeBytes: 688,
    sha256: "f19151a08a93e44910bc0421cdf91d9250ca26e003bc05ed77ad2aaa43b1c87e",
    releaseNotes: "Sample release",
  });
  assert.equal(result.success, true);
});
