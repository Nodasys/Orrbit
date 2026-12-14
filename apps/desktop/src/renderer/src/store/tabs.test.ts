import assert from "node:assert/strict";
import test from "node:test";
import { tabDragShift, tabDragTarget, tabInsertIndex, useTabsStore } from "./tabs.js";
import { useUiStore } from "./ui.js";

Object.defineProperty(globalThis, "window", {
  configurable: true,
  value: { orrbit: null },
});

function reset(): void {
  useTabsStore.getState().reset();
  useUiStore.getState().reset();
}

test("navigation replaces the current tab and leaves the others", () => {
  reset();
  useUiStore.getState().selectDm("dm-1");
  useTabsStore.getState().openTab();
  useUiStore.getState().selectChannel("channel-1");

  const { tabs, activeId } = useTabsStore.getState();
  assert.equal(tabs.length, 2);
  assert.equal(tabs[0]?.view, "dm");
  assert.equal(tabs[0]?.selection?.id, "dm-1");
  assert.equal(tabs[1]?.id, activeId);
  assert.equal(tabs[1]?.selection?.kind, "channel");
  assert.equal(tabs[1]?.selection?.id, "channel-1");
});

test("an armed click opens the next place in a new tab", () => {
  reset();
  useUiStore.getState().selectDm("dm-1");
  useTabsStore.getState().armNewTab();
  useUiStore.getState().selectConversation("conv-1");

  const { tabs, activeId } = useTabsStore.getState();
  assert.equal(tabs.length, 2);
  assert.equal(tabs[0]?.view, "dm");
  assert.equal(tabs[1]?.id, activeId);
  assert.equal(tabs[1]?.selection?.id, "conv-1");
  assert.equal(useTabsStore.getState().armed, false);
});

test("an armed click on the current place duplicates that tab", () => {
  reset();
  useUiStore.getState().openSettings("account.profile");
  useTabsStore.getState().armNewTab();
  useTabsStore.getState().settleArmed();

  const { tabs } = useTabsStore.getState();
  assert.equal(tabs.length, 2);
  assert.equal(tabs[0]?.view, "settings");
  assert.equal(tabs[1]?.view, "settings");
  assert.equal(tabs[1]?.settingsSection, "account.profile");
  assert.notEqual(tabs[0]?.id, tabs[1]?.id);
});

test("closing the active tab restores the neighbor", async () => {
  reset();
  useUiStore.getState().openSettings("help.shortcuts");
  const settingsId = useTabsStore.getState().activeId;
  useTabsStore.getState().openTab();
  assert.equal(useUiStore.getState().activeView, "home");

  await useTabsStore.getState().closeTab(useTabsStore.getState().activeId);
  assert.equal(useTabsStore.getState().tabs.length, 1);
  assert.equal(useTabsStore.getState().activeId, settingsId);
  assert.equal(useUiStore.getState().activeView, "settings");
  assert.equal(useUiStore.getState().settingsSection, "help.shortcuts");
});

test("closing the last tab returns home", async () => {
  reset();
  useUiStore.getState().selectDm(null);
  await useTabsStore.getState().closeTab(useTabsStore.getState().activeId);
  assert.equal(useTabsStore.getState().tabs.length, 1);
  assert.equal(useTabsStore.getState().tabs[0]?.view, "home");
  assert.equal(useUiStore.getState().activeView, "home");
});

test("moveTab reorders tabs and keeps the active one", () => {
  reset();
  useUiStore.getState().selectDm("dm-1");
  useTabsStore.getState().openTab();
  useUiStore.getState().selectChannel("channel-1");
  const before = useTabsStore.getState().tabs.map((tab) => tab.id);
  const activeId = useTabsStore.getState().activeId;
  useTabsStore.getState().moveTab(before[1]!, 0);
  assert.deepEqual(
    useTabsStore.getState().tabs.map((tab) => tab.id),
    [before[1], before[0]],
  );
  assert.equal(useTabsStore.getState().activeId, activeId);
  useTabsStore.getState().moveTab("missing", 0);
  assert.equal(useTabsStore.getState().tabs[0]?.id, before[1]);
});

test("drag math slides neighbors and lands on the slot under the pointer", () => {
  assert.equal(tabDragTarget(2, -40, 100, 3), 2);
  assert.equal(tabDragTarget(2, -60, 100, 3), 1);
  assert.equal(tabDragTarget(2, -250, 100, 3), 0);
  assert.equal(tabDragShift(0, 2, 0, 100), 100);
  assert.equal(tabDragShift(1, 2, 0, 100), 100);
  assert.equal(tabDragShift(2, 2, 0, 100), 0);
  assert.equal(tabDragShift(1, 0, 2, 100), -100);
});

test("tabInsertIndex uses the midpoint of the tabs left behind", () => {
  const slots = [
    { left: 0, width: 100 },
    { left: 100, width: 100 },
  ];
  assert.equal(tabInsertIndex(40, slots), 0);
  assert.equal(tabInsertIndex(60, slots), 1);
  assert.equal(tabInsertIndex(160, slots), 2);
});

test("opening tabs past the cap drops the oldest inactive tab", () => {
  reset();
  const firstId = useTabsStore.getState().activeId;
  for (let i = 0; i < 20; i += 1) useTabsStore.getState().openTab();
  const { tabs, activeId } = useTabsStore.getState();
  assert.equal(tabs.length, 20);
  assert.equal(
    tabs.some((tab) => tab.id === firstId),
    false,
  );
  assert.equal(tabs.at(-1)?.id, activeId);
});
