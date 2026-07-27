import assert from "node:assert/strict";
import test from "node:test";
import { nextListIndex } from "./focus.js";

test("list keyboard navigation wraps and supports Home and End", () => {
  assert.equal(nextListIndex(2, 3, "ArrowDown"), 0);
  assert.equal(nextListIndex(0, 3, "ArrowUp"), 2);
  assert.equal(nextListIndex(1, 3, "Home"), 0);
  assert.equal(nextListIndex(1, 3, "End"), 2);
});
