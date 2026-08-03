import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  extractPdfText,
  extractPlainText,
  inspectArchiveMeta,
  normalizeExtractedText,
} from "./text-extract.js";
import { buildStoreZip } from "./zip-reader.js";

describe("text extraction", () => {
  it("normalizes control characters", () => {
    assert.equal(normalizeExtractedText("hello\u0000\u0001world"), "hello world");
  });

  it("extracts plain text with line refs", () => {
    const buf = Buffer.from("alpha\nbeta\ngamma", "utf8");
    const result = extractPlainText(buf, "txt");
    assert.equal(result.extractor, "plain");
    assert.ok(result.segments.length >= 1);
    assert.match(result.segments[0]!.content, /alpha/);
  });

  it("guards CSV formulas", () => {
    const buf = Buffer.from("=CMD()\nsafe", "utf8");
    const result = extractPlainText(buf, "csv");
    assert.match(result.segments[0]!.content, /^'=CMD/);
  });

  it("extracts embedded PDF text heuristically", () => {
    const pdf = Buffer.from(
      "%PDF-1.4\n1 0 obj\n<< /Type /Page >>\nendobj\nBT (Hello Orrbit) Tj ET\n%%EOF\n",
      "latin1",
    );
    const result = extractPdfText(pdf);
    assert.equal(result.extractor, "pdf-embedded");
    assert.match(
      result.previewExcerpt + result.segments.map((s) => s.content).join(""),
      /Hello Orrbit/,
    );
  });

  it("lists archive entries safely", () => {
    const zip = buildStoreZip([
      { path: "a.txt", data: Buffer.from("one") },
      { path: "nested/b.txt", data: Buffer.from("two") },
    ]);
    const meta = inspectArchiveMeta(zip);
    assert.equal(meta.entryCount, 2);
    assert.ok(meta.listing.includes("a.txt"));
  });

  it("rejects path traversal names in zip writer", () => {
    const zip = buildStoreZip([{ path: "../evil.txt", data: Buffer.from("x") }]);
    const meta = inspectArchiveMeta(zip);
    assert.ok(!meta.listing.some((n) => n.includes("..")));
  });
});
