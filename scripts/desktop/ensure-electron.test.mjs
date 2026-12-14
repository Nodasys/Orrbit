import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { electronBinaryReady } from "./ensure-electron.mjs";

test("electron is ready only when the downloaded binary matches the package", () => {
  const dir = mkdtempSync(join(tmpdir(), "orrbit-electron-"));
  try {
    writeFileSync(join(dir, "package.json"), JSON.stringify({ version: "43.7.7" }));
    assert.equal(electronBinaryReady(dir), false);
    mkdirSync(join(dir, "dist"));
    writeFileSync(join(dir, "dist", "version"), "v43.7.7");
    writeFileSync(join(dir, "path.txt"), "electron.exe");
    writeFileSync(join(dir, "dist", "electron.exe"), "");
    assert.equal(electronBinaryReady(dir), true);
    writeFileSync(join(dir, "dist", "version"), "v0.0.0");
    assert.equal(electronBinaryReady(dir), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
