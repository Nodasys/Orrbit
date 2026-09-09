import assert from "node:assert/strict";
import test from "node:test";
import { isSafeStagedSourcePath, pathIsInsideRoot } from "./offline-path-guard.js";

test("staging source rejects relative, UNC, and basename mismatch", () => {
  assert.equal(isSafeStagedSourcePath("relative/file.txt", "file.txt"), false);
  assert.equal(isSafeStagedSourcePath("\\\\server\\share\\file.txt", "file.txt"), false);
  assert.equal(isSafeStagedSourcePath("C:\\Users\\a\\secret.txt", "other.txt"), false);
  assert.equal(isSafeStagedSourcePath("C:\\Users\\a\\file.txt", "file.txt"), true);
});

test("pathIsInsideRoot rejects escape", () => {
  assert.equal(
    pathIsInsideRoot("C:\\app\\offline-staging\\a\\b", "C:\\app\\offline-staging"),
    true,
  );
  assert.equal(pathIsInsideRoot("C:\\app\\offline-staging", "C:\\app\\offline-staging"), false);
  assert.equal(
    pathIsInsideRoot("C:\\Windows\\System32\\cmd.exe", "C:\\app\\offline-staging"),
    false,
  );
});
