import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  applySpoilerRanges,
  excerptForSnapshot,
  isBlankMessageContent,
  parseSpoilerSegments,
  redactSpoilers,
  wrapAsSpoiler,
} from "./spoilers.js";

describe("spoilers", () => {
  test("redacts tag spoilers", () => {
    assert.equal(
      redactSpoilers("hello [spoiler]secret[/spoiler] world"),
      "hello [spoiler] world",
    );
  });

  test("redacts legacy pipe spoilers", () => {
    assert.equal(redactSpoilers("hello ||secret|| world"), "hello [spoiler] world");
  });

  test("parses tag segments", () => {
    assert.deepEqual(parseSpoilerSegments("a [spoiler]b[/spoiler] c"), [
      { type: "text", value: "a " },
      { type: "spoiler", value: "b" },
      { type: "text", value: " c" },
    ]);
  });

  test("parses legacy segments", () => {
    assert.deepEqual(parseSpoilerSegments("a ||b|| c"), [
      { type: "text", value: "a " },
      { type: "spoiler", value: "b" },
      { type: "text", value: " c" },
    ]);
  });

  test("wrapAsSpoiler uses tags", () => {
    assert.equal(wrapAsSpoiler("x"), "[spoiler]x[/spoiler]");
  });

  test("wrapAsSpoiler ignores empty selection", () => {
    assert.equal(wrapAsSpoiler("   "), "");
  });

  test("applySpoilerRanges leaves plain text readable until send", () => {
    assert.equal(
      applySpoilerRanges("hello secret world", [{ start: 6, end: 12 }]),
      "hello [spoiler]secret[/spoiler] world",
    );
    assert.equal(isBlankMessageContent("[spoiler][/spoiler]"), true);
    assert.equal(isBlankMessageContent("[spoiler]hi[/spoiler]"), false);
  });

  test("excerpt truncates after redaction", () => {
    const excerpt = excerptForSnapshot("[spoiler]long secret text here[/spoiler] and more", 10);
    assert.ok(excerpt.includes("[spoiler]") || excerpt.length <= 10);
  });
});
