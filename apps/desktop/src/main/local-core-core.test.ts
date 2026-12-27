import assert from "node:assert/strict";
import test from "node:test";
import {
  localIndexFileName,
  parseHits,
  sanitizeCacheEntry,
  sanitizeCacheKeys,
  sanitizeIds,
  sanitizeIndexBatch,
  sanitizeQuery,
} from "./local-core-core.js";

const message = {
  id: "8f9c2a5e-1b7d-4c3e-9a2f-6d5e4c3b2a1f",
  scope: "channel",
  scopeId: "c1",
  workspaceId: "w1",
  authorId: "u1",
  authorName: "Alex",
  createdAt: 1_700_000_000_000,
  body: "Bonjour",
};

test("each instance and account gets its own index file, named without revealing either", () => {
  const a = localIndexFileName("https://orrbit.example/api", "user-1");
  assert.match(a ?? "", /^index-[a-f0-9]{32}\.bin$/);
  assert.equal(localIndexFileName("https://orrbit.example", "user-1"), a, "only the origin counts");
  assert.notEqual(localIndexFileName("https://other.example", "user-1"), a);
  assert.notEqual(localIndexFileName("https://orrbit.example", "user-2"), a);
  assert.equal(a?.includes("orrbit"), false);
  assert.equal(localIndexFileName("not a url", "user-1"), null);
  assert.equal(localIndexFileName("https://orrbit.example", "../../etc"), null);
});

test("only well-formed messages reach the helper", () => {
  const batch = sanitizeIndexBatch([
    message,
    { ...message, id: "bad id" },
    { ...message, scope: "elsewhere" },
    { ...message, body: "   " },
    { ...message, createdAt: Number.NaN },
    { ...message, workspaceId: "../x", authorName: "x".repeat(500), body: "y".repeat(9_000) },
    null,
  ]);
  assert.equal(batch.length, 2);
  assert.equal(batch[1]?.workspaceId, null);
  assert.equal(batch[1]?.authorName.length, 100);
  assert.equal(batch[1]?.body.length, 8_000);
  assert.equal(sanitizeIndexBatch("nope").length, 0);
  assert.equal(sanitizeIndexBatch(Array.from({ length: 900 }, () => message)).length, 500);
  assert.deepEqual(sanitizeIds(["a", "b c", 3, "d"]), ["a", "d"]);
});

test("queries are trimmed, bounded and filtered", () => {
  assert.equal(sanitizeQuery({ q: " a " }), null, "one letter is not worth searching");
  assert.deepEqual(sanitizeQuery({ q: " fête ", workspaceId: "w1", scope: "nope", limit: 1e9 }), {
    q: "fête",
    scope: undefined,
    scopeId: undefined,
    workspaceId: "w1",
    limit: 100,
  });
  assert.equal(sanitizeQuery({ q: "x".repeat(500) })?.q.length, 200);
  assert.equal(sanitizeQuery(null), null);
});

test("hits from the helper are reshaped defensively", () => {
  const hits = parseHits([
    { id: "m1", scope: "channel", scopeId: "c1", snippet: "a \u0002b\u0003", createdAt: 5 },
    { id: "m2", scope: "weird", scopeId: "c1" },
    "junk",
  ]);
  assert.equal(hits.length, 1);
  assert.equal(hits[0]?.workspaceId, null);
  assert.equal(hits[0]?.authorName, "");
  assert.equal(parseHits(undefined).length, 0);
});

test("cache entries are checked before they reach the helper", () => {
  const entry = {
    key: "messages:channel:c1",
    kind: "channel",
    targetId: "c1",
    workspaceId: "w1",
    payload: "[]",
  };
  assert.deepEqual(sanitizeCacheEntry(entry), entry);
  assert.equal(sanitizeCacheEntry({ ...entry, workspaceId: "bad id" })?.workspaceId, null);
  assert.equal(sanitizeCacheEntry({ ...entry, key: "../../secret" }), null);
  assert.equal(sanitizeCacheEntry({ ...entry, key: "k".repeat(161) }), null);
  assert.equal(sanitizeCacheEntry({ ...entry, kind: "thread" }), null);
  assert.equal(sanitizeCacheEntry({ ...entry, targetId: "a b" }), null);
  assert.equal(sanitizeCacheEntry({ ...entry, payload: "" }), null);
  assert.equal(sanitizeCacheEntry({ ...entry, payload: 42 }), null);
  assert.equal(sanitizeCacheEntry({ ...entry, payload: "x".repeat(4 * 1024 * 1024 + 1) }), null);
  assert.equal(sanitizeCacheEntry(null), null);
  assert.deepEqual(sanitizeCacheKeys(["a:b", "a b", 3, "c"]), ["a:b", "c"]);
  assert.equal(sanitizeCacheKeys(Array.from({ length: 500 }, () => "k")).length, 200);
});
