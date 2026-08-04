import assert from "node:assert/strict";
import test from "node:test";
import { copyToClipboard } from "./clipboard.js";

test("copyToClipboard handles empty strings gracefully", async () => {
  const res = await copyToClipboard("");
  assert.equal(res, false);
});
