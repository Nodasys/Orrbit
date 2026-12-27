import assert from "node:assert/strict";
import test from "node:test";
import { desktopCrashReportSchema, scrubCrashText } from "./desktop-health.js";

test("crash text loses user folders, e-mails, ids, secrets and the install path", () => {
  const scrubbed = scrubCrashText(
    [
      "Error at file:///C:/Users/Jane%20Doe/AppData/Local/Programs/Orrbit/resources/app.asar/out/main/index.js:1:2",
      "open C:\\Users\\jane\\Documents\\notes.txt",
      "/home/jane/.config/Orrbit failed",
      "for jane.doe@example.org",
      "channel 2f1c9a3e-1b2c-4d5e-8f90-123456789abc",
      "Authorization: Bearer abc.def.ghi",
    ].join("\n"),
    4000,
  );
  assert.ok(scrubbed.includes("app.asar/out/main/index.js:1:2"));
  assert.ok(!scrubbed.includes("Programs/Orrbit"));
  assert.ok(!/jane/i.test(scrubbed), scrubbed);
  assert.ok(scrubbed.includes("<email>"));
  assert.ok(scrubbed.includes("<id>"));
  assert.ok(!scrubbed.includes("abc.def.ghi"));
  assert.equal(scrubCrashText("x".repeat(50), 10).length, 10);
});

test("crash reports reject unknown fields and bad versions", () => {
  const base = {
    id: "2f1c9a3e-1b2c-4d5e-8f90-123456789abc",
    installationId: "3f1c9a3e-1b2c-4d5e-8f90-123456789abc",
    appVersion: "0.4.4",
    channel: "stable",
    platform: "win32",
    arch: "x64",
    kind: "main-fatal",
    process: "main",
    message: "boom",
    occurredAt: new Date().toISOString(),
  };
  assert.equal(desktopCrashReportSchema.safeParse(base).success, true);
  assert.equal(desktopCrashReportSchema.safeParse({ ...base, userId: "x" }).success, false);
  assert.equal(
    desktopCrashReportSchema.safeParse({ ...base, appVersion: "latest" }).success,
    false,
  );
});
