import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import type { DesktopUpdateStatus } from "../../../../preload/bridge-types.js";
import {
  INSTALL_BEHAVIOR_TRANSLATION_KEYS,
  resolveDesktopUpdatePresentation,
  resolveDesktopUpdateTargetVersion,
} from "./desktop-update-presentation.js";

function status(patch: Partial<DesktopUpdateStatus> = {}): DesktopUpdateStatus {
  return {
    currentVersion: "0.1.1",
    channel: "stable",
    latestVersion: "0.1.2",
    updateAvailable: true,
    lastCheckedAt: null,
    releaseNotes: null,
    downloadUrl: null,
    canInstall: true,
    unavailableReason: null,
    feedConfigured: true,
    isPackaged: true,
    preferences: {
      autoCheck: true,
      autoDownload: true,
      installBehavior: "ask",
      downloadOnMetered: false,
      downloadOnBattery: false,
    },
    downloadPhase: "idle",
    downloadBytes: 0,
    downloadTotalBytes: null,
    downloadPercent: null,
    verified: false,
    readyToInstall: false,
    pendingInstallMode: null,
    packagePath: null,
    lastError: null,
    snoozeUntil: null,
    rollbackAvailable: false,
    awaitingStartupHealth: false,
    lifecycle: "available",
    ...patch,
  };
}

test("desktop update indicator follows available, downloading, ready and hidden states", () => {
  assert.equal(resolveDesktopUpdatePresentation(status())?.kind, "available");
  assert.deepEqual(
    resolveDesktopUpdatePresentation(
      status({ downloadPhase: "downloading", lifecycle: "downloading", downloadPercent: 42 }),
    ),
    { kind: "downloading", version: "0.1.2", percent: 42 },
  );
  assert.equal(
    resolveDesktopUpdatePresentation(
      status({ downloadPhase: "ready", lifecycle: "waiting_install", readyToInstall: true }),
    )?.kind,
    "ready",
  );
  assert.equal(
    resolveDesktopUpdatePresentation(status({ updateAvailable: false, lifecycle: "idle" })),
    null,
  );
});

test("snoozing hides the indicator and repeated snapshots resolve to one presentation", () => {
  const snoozed = status({ snoozeUntil: "2030-01-01T00:00:00.000Z" });
  assert.equal(resolveDesktopUpdatePresentation(snoozed, null, Date.UTC(2029, 0, 1)), null);
  assert.deepEqual(
    resolveDesktopUpdatePresentation(status()),
    resolveDesktopUpdatePresentation(status()),
  );
});

test("the ready event supplies the target without falling back to the current version", () => {
  assert.equal(
    resolveDesktopUpdateTargetVersion(status({ latestVersion: "0.1.2" }), "0.1.3"),
    "0.1.3",
  );
  assert.equal(resolveDesktopUpdateTargetVersion(status({ latestVersion: null }), null), null);
});

test("every installation mode has a canonical translated label in English and French", async () => {
  const localeRoot = new URL("../../i18n/locales/", import.meta.url);
  for (const locale of ["en", "fr"]) {
    const messages = JSON.parse(await readFile(new URL(`${locale}.json`, localeRoot), "utf8"));
    for (const [mode, key] of Object.entries(INSTALL_BEHAVIOR_TRANSLATION_KEYS)) {
      const label = key.split(".").reduce<unknown>((value, part) => {
        if (!value || typeof value !== "object") return undefined;
        return (value as Record<string, unknown>)[part];
      }, messages);
      assert.equal(typeof label, "string");
      assert.notEqual(label, mode);
    }

    const template = messages.updates.app.readyToInstall as string;
    const rendered = template.replace("{{version}}", "0.1.2");
    assert.match(rendered, /0\.1\.2/);
    assert.doesNotMatch(rendered, /\{\{|undefined|\bask\b/);
  }
});

test("desktop update entrance motion is disabled by the global reduced-motion rules", async () => {
  const styles = await readFile(new URL("../../styles.css", import.meta.url), "utf8");
  assert.match(styles, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(styles, /\.desktop-update-indicator-enter/);
});

test("an update that is already installed is not announced again", () => {
  const installed = {
    currentVersion: "0.1.2",
    updateAvailable: false,
    readyToInstall: false,
  } as const;
  assert.equal(
    resolveDesktopUpdatePresentation(
      status({ ...installed, downloadPhase: "ready", lifecycle: "validating" }),
      "0.1.2",
    ),
    null,
  );
  assert.equal(
    resolveDesktopUpdatePresentation(status({ ...installed, lifecycle: "failed" })),
    null,
  );
});
