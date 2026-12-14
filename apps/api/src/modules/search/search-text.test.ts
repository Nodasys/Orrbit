import assert from "node:assert/strict";
import { test } from "node:test";
import { excerpt, foldForSearch } from "./search-text.js";

test("search folding ignores case and accents", () => {
  assert.equal(foldForSearch("Défilement ÉTÉ"), "defilement ete");
  assert.ok(foldForSearch("Réunion produit demain").includes(foldForSearch("REUNION")));
});

test("excerpt centres on an accent-insensitive match", () => {
  const text = `${"x".repeat(100)} réunion produit ${"y".repeat(200)}`;
  const window = excerpt(text, "REUNION");
  assert.ok(window.startsWith("…"));
  assert.ok(window.endsWith("…"));
  assert.ok(window.includes("réunion produit"));
  assert.equal(excerpt("short text", "absent"), "short text");
});
