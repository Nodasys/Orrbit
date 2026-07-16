/** Contained fit scale: image fully visible inside viewport. */
export function computeFitScale(
  imageWidth: number,
  imageHeight: number,
  viewportWidth: number,
  viewportHeight: number,
): number {
  if (imageWidth <= 0 || imageHeight <= 0 || viewportWidth <= 0 || viewportHeight <= 0) {
    return 1;
  }
  // Leave breathing room so the lightbox never edge-to-edge fills the window.
  const pad = 0.9;
  return Math.min(
    (viewportWidth * pad) / imageWidth,
    (viewportHeight * pad) / imageHeight,
    1,
  );
}

export const IMAGE_VIEWER_MAX_ZOOM_MULTIPLIER = 5;

export function clampZoomScale(scale: number, fitScale: number): number {
  const min = fitScale;
  const max = fitScale * IMAGE_VIEWER_MAX_ZOOM_MULTIPLIER;
  return Math.min(max, Math.max(min, scale));
}

/** Clamp translation so some of the image remains reachable. */
export function clampPan(
  offset: { x: number; y: number },
  scale: number,
  fitScale: number,
  imageWidth: number,
  imageHeight: number,
  viewportWidth: number,
  viewportHeight: number,
): { x: number; y: number } {
  const displayW = imageWidth * scale;
  const displayH = imageHeight * scale;

  if (scale <= fitScale + 0.001 || (displayW <= viewportWidth && displayH <= viewportHeight)) {
    return { x: 0, y: 0 };
  }

  const maxX = Math.max(0, (displayW - viewportWidth) / 2);
  const maxY = Math.max(0, (displayH - viewportHeight) / 2);
  return {
    x: Math.min(maxX, Math.max(-maxX, offset.x)),
    y: Math.min(maxY, Math.max(-maxY, offset.y)),
  };
}

export function zoomPercent(scale: number, fitScale: number): number {
  if (fitScale <= 0) return 100;
  return Math.round((scale / fitScale) * 100);
}
