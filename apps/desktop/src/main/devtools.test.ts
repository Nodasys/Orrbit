import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  canOpenDevTools,
  isDevToolsShortcut,
  shouldOpenDevToolsOnStart,
} from "./devtools-policy.js";

describe("devtools policy", () => {
  test("auto-open env defaults off", () => {
    assert.equal(shouldOpenDevToolsOnStart({}), false);
    assert.equal(shouldOpenDevToolsOnStart({ ORRBIT_OPEN_DEVTOOLS_ON_START: "false" }), false);
    assert.equal(shouldOpenDevToolsOnStart({ ORRBIT_OPEN_DEVTOOLS_ON_START: "true" }), true);
  });

  test("devtools shortcuts are recognized", () => {
    assert.equal(isDevToolsShortcut({ type: "keyDown", key: "F12" }), true);
    assert.equal(
      isDevToolsShortcut({ type: "keyDown", key: "I", control: true, shift: true }),
      true,
    );
    assert.equal(isDevToolsShortcut({ type: "keyDown", key: "I", control: true }), false);
    assert.equal(isDevToolsShortcut({ type: "keyUp", key: "F12" }), false);
  });

  test("open gate requires developer mode", () => {
    assert.equal(canOpenDevTools(false), false);
    assert.equal(canOpenDevTools(true), true);
  });
});
