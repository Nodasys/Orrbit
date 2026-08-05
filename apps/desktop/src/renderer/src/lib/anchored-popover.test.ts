import assert from "node:assert/strict";
import test from "node:test";
import { computeAnchoredPosition } from "./anchored-popover.js";

const anchorTopRight = {
  x: 900,
  y: 40,
  width: 200,
  height: 48,
  top: 40,
  right: 1100,
  bottom: 88,
  left: 900,
};

const anchorBottomLeft = {
  x: 16,
  y: 640,
  width: 220,
  height: 48,
  top: 640,
  right: 236,
  bottom: 688,
  left: 16,
};

test("dashboard trigger prefers opening downward and aligns to the end", () => {
  const position = computeAnchoredPosition({
    anchor: anchorTopRight,
    popoverWidth: 240,
    popoverHeight: 220,
    preferredSide: "bottom",
    align: "end",
    viewportWidth: 1280,
    viewportHeight: 720,
  });
  assert.equal(position.side, "bottom");
  assert.ok(position.top >= anchorTopRight.bottom);
  assert.ok(position.left + 240 <= 1280 - 8);
  assert.ok(position.left >= 8);
});

test("sidebar trigger prefers opening upward", () => {
  const position = computeAnchoredPosition({
    anchor: anchorBottomLeft,
    popoverWidth: 220,
    popoverHeight: 220,
    preferredSide: "top",
    align: "start",
    viewportWidth: 1280,
    viewportHeight: 720,
  });
  assert.equal(position.side, "top");
  assert.ok(position.top + 220 <= anchorBottomLeft.top);
});

test("menu flips when preferred side lacks space", () => {
  const crampedTop = {
    ...anchorTopRight,
    top: 8,
    bottom: 40,
    y: 8,
    height: 32,
  };
  const position = computeAnchoredPosition({
    anchor: crampedTop,
    popoverWidth: 240,
    popoverHeight: 280,
    preferredSide: "top",
    align: "end",
    viewportWidth: 1280,
    viewportHeight: 720,
  });
  assert.equal(position.side, "bottom");
});

test("menu remains inside the viewport when near the edge", () => {
  const position = computeAnchoredPosition({
    anchor: { ...anchorTopRight, left: 1200, right: 1270, x: 1200, width: 70 },
    popoverWidth: 260,
    popoverHeight: 200,
    preferredSide: "bottom",
    align: "end",
    viewportWidth: 1280,
    viewportHeight: 720,
  });
  assert.ok(position.left >= 8);
  assert.ok(position.left + 260 <= 1280 - 8);
  assert.ok(position.top >= 8);
  assert.ok(position.top + 200 <= 720 - 8);
});
