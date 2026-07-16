import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  clampPan,
  clampZoomScale,
  computeFitScale,
  IMAGE_VIEWER_MAX_ZOOM_MULTIPLIER,
  zoomPercent,
} from "./image-viewer-math.js";

describe("image viewer math", () => {
  test("fit scale never enlarges smaller images", () => {
    assert.equal(computeFitScale(100, 100, 800, 600), 1);
  });

  test("fit scale shrinks larger images to fit with padding", () => {
    assert.equal(computeFitScale(2000, 1000, 1000, 1000), 0.45);
  });

  test("zoom cannot go below fit scale", () => {
    const fit = 0.4;
    assert.equal(clampZoomScale(0.1, fit), fit);
  });

  test("zoom cannot exceed max multiplier", () => {
    const fit = 0.5;
    assert.equal(clampZoomScale(100, fit), fit * IMAGE_VIEWER_MAX_ZOOM_MULTIPLIER);
  });

  test("pan is centered when at fit scale", () => {
    assert.deepEqual(
      clampPan({ x: 40, y: -20 }, 0.5, 0.5, 1000, 800, 500, 400),
      { x: 0, y: 0 },
    );
  });

  test("zoom percent is relative to fit", () => {
    assert.equal(zoomPercent(1, 0.5), 200);
  });
});
