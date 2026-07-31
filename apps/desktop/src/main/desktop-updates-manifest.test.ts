import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { test } from "node:test";
import {
  desktopManifestSigningPayload,
  verifyDesktopManifestSignature,
} from "./desktop-updates-manifest.js";

test("signed manifest verification covers every release field", () => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const manifest: Record<string, unknown> = {
    product: "orrbit",
    channel: "development",
    version: "0.1.2",
    sha256: "a".repeat(64),
    packageSizeBytes: 42,
  };
  manifest.manifestSignature = sign(
    "RSA-SHA256",
    Buffer.from(desktopManifestSigningPayload(manifest)),
    privateKey,
  ).toString("base64");
  const publicPem = publicKey.export({ type: "spki", format: "pem" }).toString();
  assert.equal(verifyDesktopManifestSignature(manifest, publicPem), true);
  assert.equal(
    verifyDesktopManifestSignature({ ...manifest, channel: "stable" }, publicPem),
    false,
  );
});
