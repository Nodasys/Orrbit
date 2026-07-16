import assert from "node:assert/strict";
import { describe, it } from "node:test";

/** Pure layout decision used by SmartImageGallery. */
function galleryLayout(count: number, maxVisible = 4): "single" | "pair" | "triple" | "grid" {
  if (count <= 1) return "single";
  if (count === 2) return "pair";
  if (count === 3) return "triple";
  return "grid";
}

function overflowCount(total: number, maxVisible = 4): number {
  return Math.max(0, total - maxVisible);
}

describe("smart gallery layout", () => {
  it("picks layouts by count", () => {
    assert.equal(galleryLayout(1), "single");
    assert.equal(galleryLayout(2), "pair");
    assert.equal(galleryLayout(3), "triple");
    assert.equal(galleryLayout(5), "grid");
  });

  it("computes overflow counter", () => {
    assert.equal(overflowCount(4), 0);
    assert.equal(overflowCount(9, 4), 5);
  });
});
