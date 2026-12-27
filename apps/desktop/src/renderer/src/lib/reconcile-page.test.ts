import assert from "node:assert/strict";
import test from "node:test";
import { reconcileWithLatestPage } from "./reconcile-page.js";

interface Item {
  id: string;
  createdAt: string;
  pending?: boolean;
  reply?: boolean;
}

const at = (minute: number) => `2026-12-27T10:${String(minute).padStart(2, "0")}:00.000Z`;
const item = (id: string, minute: number, extra: Partial<Item> = {}): Item => ({
  id,
  createdAt: at(minute),
  ...extra,
});
const options = {
  pending: (entry: Item) => Boolean(entry.pending),
  outsidePage: (entry: Item) => Boolean(entry.reply),
};
const ids = (list: Item[]) => list.map((entry) => entry.id);

test("a kept message the latest page no longer has was deleted meanwhile", () => {
  const shown = [item("a", 1), item("gone", 2), item("b", 3)];
  const page = [item("a", 1), item("b", 3)];
  assert.deepEqual(ids(reconcileWithLatestPage(shown, page, true, options)), ["a", "b"]);
});

test("newer, pending and reply messages stay; older history stays while there is more", () => {
  const shown = [
    item("old", 0),
    item("a", 5),
    item("reply", 6, { reply: true }),
    item("sending", 7, { pending: true }),
    item("b", 8),
    item("live", 9),
  ];
  const page = [item("a", 5), item("b", 8)];
  assert.deepEqual(ids(reconcileWithLatestPage(shown, page, true, options)), [
    "old",
    "a",
    "reply",
    "sending",
    "b",
    "live",
  ]);
  // Nothing before the page on the server: older kept messages were deleted.
  assert.deepEqual(ids(reconcileWithLatestPage(shown, page, false, options)), [
    "a",
    "reply",
    "sending",
    "b",
    "live",
  ]);
});

test("an empty last page empties the conversation, but not what is being sent", () => {
  const shown = [item("a", 1), item("sending", 2, { pending: true })];
  assert.deepEqual(ids(reconcileWithLatestPage(shown, [], false, options)), ["sending"]);
  assert.deepEqual(ids(reconcileWithLatestPage(shown, [], true, options)), ["a", "sending"]);
});

test("nothing to drop returns the same list", () => {
  const shown = [item("a", 1)];
  assert.equal(reconcileWithLatestPage(shown, [item("a", 1)], true, options), shown);
});

test("dropped messages leave the search index", async () => {
  const removed: string[][] = [];
  (globalThis as { window?: unknown }).window = {
    orrbit: { localCore: { remove: async (ids: string[]) => removed.push(ids) } },
  };
  const { forgetDropped } = await import("./reconcile-page.js");
  const before = [item("a", 1), item("gone", 2)];
  forgetDropped(before, before);
  forgetDropped(before, [item("a", 1)]);
  assert.deepEqual(removed, [["gone"]]);
});
