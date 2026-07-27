import assert from "node:assert/strict";
import test from "node:test";
import { normalizeGlobalAccelerator } from "./global-shortcut-core.js";

test("global accelerators are normalized and unsafe combinations rejected", () => {
  assert.equal(normalizeGlobalAccelerator("control + alt + o"), "Ctrl+Alt+O");
  assert.equal(normalizeGlobalAccelerator("Shift+F12"), "Shift+F12");
  assert.equal(normalizeGlobalAccelerator("O"), null);
  assert.equal(normalizeGlobalAccelerator("Alt+F4"), null);
  assert.equal(normalizeGlobalAccelerator("Ctrl+Alt+Delete"), null);
  assert.equal(normalizeGlobalAccelerator("Ctrl+Nope"), null);
});
