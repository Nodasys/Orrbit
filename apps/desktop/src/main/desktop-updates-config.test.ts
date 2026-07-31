import assert from "node:assert/strict";
import { test } from "node:test";
import { desktopUpdateTrustPolicy, parseDesktopReleaseConfig } from "./desktop-updates-config.js";

const internalConfig = parseDesktopReleaseConfig({
  feeds: {
    stable: "https://updates.example/stable/manifest.json",
    development: "https://updates.example/development/manifest.json",
  },
  publicKeyPem: "public key",
  trustedOrigins: [],
  allowDevelopmentChannel: true,
  allowUnsignedAuthenticodeChannels: ["stable", "beta", "development"],
});

test("locally approved channels may omit Authenticode", () => {
  assert.ok(internalConfig);
  assert.equal(
    desktopUpdateTrustPolicy("development", internalConfig, true, "win32").requireAuthenticode,
    false,
  );
  assert.equal(
    desktopUpdateTrustPolicy("stable", internalConfig, true, "win32").requireAuthenticode,
    false,
  );
  assert.equal(
    desktopUpdateTrustPolicy("beta", internalConfig, true, "win32").requireAuthenticode,
    false,
  );
  assert.equal(
    desktopUpdateTrustPolicy("development", null, true, "win32").requireAuthenticode,
    true,
  );
});

test("hostile or malformed unsigned-channel configuration fails closed", () => {
  assert.equal(parseDesktopReleaseConfig(null), null);
  assert.equal(parseDesktopReleaseConfig({ allowUnsignedAuthenticodeChannels: ["unknown"] }), null);
  assert.equal(
    parseDesktopReleaseConfig({
      allowDevelopmentChannel: false,
      allowUnsignedAuthenticodeChannels: ["development"],
    }),
    null,
  );
  assert.equal(
    parseDesktopReleaseConfig({ feeds: { hostile: "https://evil.example/feed" } }),
    null,
  );
  assert.equal(parseDesktopReleaseConfig({ feeds: { stable: "file:///tmp/feed" } }), null);
  assert.ok(parseDesktopReleaseConfig({ allowUnsignedAuthenticodeChannels: ["stable", "beta"] }));
});

test("renderer-selectable channels cannot alter the packaged policy", () => {
  const remoteManifest = { channel: "development", requireAuthenticode: false };
  assert.equal(
    desktopUpdateTrustPolicy(remoteManifest.channel as "development", null, true, "win32")
      .requireAuthenticode,
    true,
  );
});
