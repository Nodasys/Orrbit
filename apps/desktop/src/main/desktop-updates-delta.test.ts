import assert from "node:assert/strict";
import test from "node:test";
import { parseDeltaInfo } from "./desktop-updates-delta.js";

const valid = {
  format: 1,
  indexUrl: "https://example.invalid/desktop-updates/delta/indexes/delta-0.4.4.json",
  indexSha256: "a".repeat(64),
  indexSizeBytes: 250_000,
  chunkBaseUrl: "https://example.invalid/desktop-updates/delta/chunks",
};

test("a delta entry needs a known format, an exact index hash and a sane size", () => {
  const parsed = parseDeltaInfo(valid);
  assert.ok(parsed);
  assert.equal(parsed.chunkBaseUrl.endsWith("/"), true, "chunk paths resolve under the base");
  assert.equal(parseDeltaInfo({ ...valid, format: 2 }), null);
  assert.equal(parseDeltaInfo({ ...valid, indexSha256: "abc" }), null);
  assert.equal(parseDeltaInfo({ ...valid, indexSizeBytes: 0 }), null);
  assert.equal(parseDeltaInfo({ ...valid, indexSizeBytes: 50_000_000 }), null);
  assert.equal(parseDeltaInfo(null), null);
  assert.equal(parseDeltaInfo("delta"), null);
});
