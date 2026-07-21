import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  canAutoDownload,
  DEFAULT_DESKTOP_UPDATE_PREFERENCES,
  isSnoozed,
  isUnsafeToRestart,
  shouldSkipAutoCheck,
  wouldDowngrade,
} from "./desktop-updates-policy.js";
import { isNewerVersion } from "./desktop-updates-version.js";
import { verifyUpdatePackage } from "./desktop-updates-verify.js";

describe("desktop update policy", () => {
  test("skips auto-check when disabled or too recent", () => {
    assert.equal(
      shouldSkipAutoCheck({ autoCheck: false, lastCheckedAt: null }),
      true,
    );
    assert.equal(
      shouldSkipAutoCheck({
        autoCheck: true,
        lastCheckedAt: new Date(Date.now() - 5 * 60 * 1000).toISOString(),
      }),
      true,
    );
    assert.equal(
      shouldSkipAutoCheck({
        autoCheck: true,
        lastCheckedAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
      }),
      false,
    );
  });

  test("auto-download respects metered and battery defaults", () => {
    const base = {
      autoDownload: true,
      updateAvailable: true,
      alreadyDownloaded: false,
      feedHasPackage: true,
      downloadOnBattery: false,
      downloadOnMetered: false,
      onBattery: false,
      metered: false,
    };
    assert.equal(canAutoDownload(base), true);
    assert.equal(canAutoDownload({ ...base, onBattery: true }), false);
    assert.equal(canAutoDownload({ ...base, metered: true }), false);
    assert.equal(
      canAutoDownload({ ...base, metered: true, downloadOnMetered: true }),
      true,
    );
  });

  test("default install behavior is ask", () => {
    assert.equal(DEFAULT_DESKTOP_UPDATE_PREFERENCES.installBehavior, "ask");
    assert.equal(DEFAULT_DESKTOP_UPDATE_PREFERENCES.autoDownload, true);
  });

  test("unsafe restart detection", () => {
    assert.equal(
      isUnsafeToRestart({
        composing: true,
        transferring: false,
        inCall: false,
        criticalOperation: false,
        instanceUpdateActive: false,
      }),
      true,
    );
    assert.equal(
      isUnsafeToRestart({
        composing: false,
        transferring: false,
        inCall: false,
        criticalOperation: false,
        instanceUpdateActive: false,
      }),
      false,
    );
  });

  test("downgrade detection", () => {
    assert.equal(wouldDowngrade("0.1.0", "0.2.0", isNewerVersion), true);
    assert.equal(wouldDowngrade("0.3.0", "0.2.0", isNewerVersion), false);
  });

  test("snooze", () => {
    assert.equal(isSnoozed(null), false);
    assert.equal(isSnoozed(new Date(Date.now() + 60_000).toISOString()), true);
    assert.equal(isSnoozed(new Date(Date.now() - 60_000).toISOString()), false);
  });
});

describe("desktop update verification", () => {
  test("accepts matching sha256 and optional signature", async () => {
    const dir = mkdtempSync(join(tmpdir(), "orrbit-upd-"));
    const filePath = join(dir, "pkg.bin");
    const payload = Buffer.from("orrbit-update-package");
    writeFileSync(filePath, payload);
    const sha256 = createHash("sha256").update(payload).digest("hex");

    const okChecksum = await verifyUpdatePackage({
      filePath,
      expectedSha256: sha256,
      signatureBase64: null,
      publicKeyPem: null,
    });
    assert.equal(okChecksum.ok, true);

    const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const signature = sign("RSA-SHA256", Buffer.from(sha256, "hex"), privateKey).toString("base64");
    const okSigned = await verifyUpdatePackage({
      filePath,
      expectedSha256: sha256,
      signatureBase64: signature,
      publicKeyPem: publicKey.export({ type: "spki", format: "pem" }).toString(),
    });
    assert.equal(okSigned.ok, true);

    const bad = await verifyUpdatePackage({
      filePath,
      expectedSha256: "00".repeat(32),
      signatureBase64: null,
      publicKeyPem: null,
    });
    assert.equal(bad.ok, false);
  });
});
