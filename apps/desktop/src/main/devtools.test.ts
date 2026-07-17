import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  canOpenDevTools,
  canUseDeveloperReload,
  classifyReloadShortcut,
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
    assert.equal(canUseDeveloperReload(false), false);
    assert.equal(canUseDeveloperReload(true), true);
  });

  test("reload shortcuts are classified", () => {
    assert.equal(
      classifyReloadShortcut({ type: "keyDown", key: "r", control: true }),
      "reload",
    );
    assert.equal(
      classifyReloadShortcut({ type: "keyDown", key: "R", control: true, shift: true }),
      "force-reload",
    );
    assert.equal(
      classifyReloadShortcut({ type: "keyDown", key: "r", meta: true }),
      "reload",
    );
    assert.equal(classifyReloadShortcut({ type: "keyDown", key: "F5" }), "reload");
    assert.equal(
      classifyReloadShortcut({ type: "keyDown", key: "F5", control: true }),
      "force-reload",
    );
    assert.equal(
      classifyReloadShortcut({ type: "keyDown", key: "F5", shift: true }),
      "force-reload",
    );
    assert.equal(classifyReloadShortcut({ type: "keyDown", key: "r" }), null);
    assert.equal(
      classifyReloadShortcut({ type: "keyDown", key: "r", control: true, alt: true }),
      null,
    );
    assert.equal(classifyReloadShortcut({ type: "keyUp", key: "r", control: true }), null);
  });
});
