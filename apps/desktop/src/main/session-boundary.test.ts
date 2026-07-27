import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("preload has no raw credential or generic crypto bridge", () => {
  const preload = readFileSync(
    new URL("../preload/index.ts", import.meta.url),
    "utf8",
  );
  const store = readFileSync(new URL("./session-store.ts", import.meta.url), "utf8");
  assert.doesNotMatch(preload, /SESSION_CHANNELS\.(GET|SET)\b/);
  assert.doesNotMatch(preload, /refreshToken/);
  assert.doesNotMatch(preload, /\b(encrypt|decrypt)\s*:/);
  assert.doesNotMatch(
    preload,
    /from "\.\.\/main\/(?:session-store|machine-settings|instance-connection|external-link|desktop-notifications|app-activity|deep-links|offline-store|app-recovery)\.js"/,
  );
  assert.doesNotMatch(store, /Buffer\.from\(json/);
  assert.match(store, /SECURE_STORAGE_UNAVAILABLE/);
  assert.match(store, /refreshInFlight/);
});

test("sandboxed windows load a CommonJS preload", () => {
  const main = readFileSync(new URL("./index.ts", import.meta.url), "utf8");
  const build = readFileSync(
    new URL("../../electron.vite.config.ts", import.meta.url),
    "utf8",
  );
  assert.match(main, /sandbox:\s*true/);
  assert.match(main, /preload\/index\.cjs/);
  assert.match(build, /format:\s*"cjs"/);
  assert.match(build, /entryFileNames:\s*"\[name\]\.cjs"/);
});
