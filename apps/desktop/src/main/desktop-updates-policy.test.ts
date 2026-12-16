import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import {
  canAutoDownload,
  DEFAULT_DESKTOP_UPDATE_PREFERENCES,
  installerArguments,
  isSnoozed,
  isUnsafeToRestart,
  reconcileUpdateState,
  shouldSkipAutoCheck,
  wouldDowngrade,
} from "./desktop-updates-policy.js";
import { verifyUpdatePackage } from "./desktop-updates-verify.js";
import { isNewerVersion } from "./desktop-updates-version.js";

describe("desktop update policy", () => {
  test("skips auto-check when disabled or too recent", () => {
    assert.equal(shouldSkipAutoCheck({ autoCheck: false, lastCheckedAt: null }), true);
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
    assert.equal(canAutoDownload({ ...base, metered: true, downloadOnMetered: true }), true);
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

describe("state left by the previous run", () => {
  const leftover = (patch: Record<string, unknown> = {}) => ({
    latestVersion: "0.4.0" as string | null,
    pendingPackage: { version: "0.4.0", path: "orrbit-0.4.0.exe" } as {
      version: string;
      path: string;
    } | null,
    rollbackPackage: null,
    pendingInstallMode: null as "ask" | "on_restart" | null,
    awaitingHealthVersion: null as string | null,
    downloadPhase: "ready",
    lifecycle: "waiting_install",
    lastError: null as string | null,
    lastInstallFailed: false,
    ...patch,
  });
  const running = (currentVersion: string, fileExists = true) => ({
    currentVersion,
    isNewer: isNewerVersion,
    fileExists: () => fileExists,
  });

  test("an installed update is no longer ready, even when installed by hand", () => {
    const state = leftover();
    assert.equal(reconcileUpdateState(state, running("0.4.0")), false);
    assert.equal(state.pendingPackage, null);
    assert.equal(state.downloadPhase, "idle");
    assert.equal(state.lifecycle, "idle");
  });

  test("right after an update the package is kept for the health check but not offered", () => {
    const state = leftover({ awaitingHealthVersion: "0.4.0", lifecycle: "installing" });
    assert.equal(reconcileUpdateState(state, running("0.4.0")), false);
    assert.notEqual(state.pendingPackage, null);
    assert.equal(state.downloadPhase, "idle");
    assert.equal(state.lifecycle, "validating");
  });

  test("an installer that did not finish is reported and stays available", () => {
    const state = leftover({ awaitingHealthVersion: "0.4.0", lifecycle: "installing" });
    assert.equal(reconcileUpdateState(state, running("0.3.2")), true);
    assert.equal(state.awaitingHealthVersion, null);
    assert.equal(state.lastInstallFailed, true);
    assert.equal(state.downloadPhase, "ready");
    assert.ok(state.lastError);
  });

  test("an interrupted download or a missing file goes back to available", () => {
    const interrupted = leftover({ pendingPackage: null, downloadPhase: "downloading" });
    reconcileUpdateState(interrupted, running("0.3.2"));
    assert.equal(interrupted.downloadPhase, "idle");
    assert.equal(interrupted.lifecycle, "available");
    const missing = leftover({ pendingInstallMode: "on_restart" });
    reconcileUpdateState(missing, running("0.3.2", false));
    assert.equal(missing.pendingPackage, null);
    assert.equal(missing.pendingInstallMode, null);
  });

  test("a failed rollback does not stay in progress forever", () => {
    const rollbackPackage = { version: "0.3.2", path: "orrbit-0.3.2.exe" };
    const done = leftover({ pendingPackage: null, rollbackPackage, lifecycle: "rolling_back" });
    reconcileUpdateState(done, running("0.3.2"));
    assert.equal(done.lifecycle, "rolling_back");
    const failed = leftover({ pendingPackage: null, rollbackPackage, lifecycle: "rolling_back" });
    reconcileUpdateState(failed, running("0.4.0"));
    assert.equal(failed.lifecycle, "idle");
  });
});

test("updates install silently and reopen the app, with the wizard as fallback", () => {
  assert.deepEqual(installerArguments({ relaunch: true, silent: true }), [
    "--updated",
    "/S",
    "--force-run",
  ]);
  assert.deepEqual(installerArguments({ relaunch: false, silent: true }), ["--updated", "/S"]);
  assert.deepEqual(installerArguments({ relaunch: true, silent: false }), ["--updated"]);
});
