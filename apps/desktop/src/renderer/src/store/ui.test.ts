import assert from "node:assert/strict";
import test from "node:test";
import { useUiStore } from "./ui.js";

Object.defineProperty(globalThis, "window", {
  configurable: true,
  value: { orrbit: null },
});

test("Home is a first-class view and workspace or DM navigation exits it", () => {
  useUiStore.getState().reset();
  useUiStore.getState().selectHome();
  assert.equal(useUiStore.getState().activeView, "home");
  assert.equal(useUiStore.getState().activeSelection, null);

  useUiStore.getState().selectChannel("channel");
  assert.equal(useUiStore.getState().activeView, "workspace");

  useUiStore.getState().selectHome();
  useUiStore.getState().selectDm("conversation");
  assert.equal(useUiStore.getState().activeView, "dm");
  assert.deepEqual(useUiStore.getState().activeSelection, {
    kind: "dm",
    id: "conversation",
  });
});
