export interface CropAreaPixels {
  x: number;
  xRound?: number;
  y: number;
  yRound?: number;
  width: number;
  widthRound?: number;
  height: number;
  heightRound?: number;
}

export interface CropTransform {
  zoom: number;
  rotation: number;
  crop: CropAreaPixels;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Minimum zoom so the crop area is fully covered by the image. */
export function computeMinimumCoverZoom(
  mediaWidth: number,
  mediaHeight: number,
  cropWidth: number,
  cropHeight: number,
): number {
  if (mediaWidth <= 0 || mediaHeight <= 0 || cropWidth <= 0 || cropHeight <= 0) {
    return 1;
  }
  return Math.max(cropWidth / mediaWidth, cropHeight / mediaHeight);
}

export function normalizeCropArea(area: CropAreaPixels): CropAreaPixels {
  return {
    x: area.xRound ?? area.x,
    y: area.yRound ?? area.y,
    width: area.widthRound ?? area.width,
    height: area.heightRound ?? area.height,
  };
}

export function cropMatchesOutputDimensions(
  crop: CropAreaPixels,
  outputWidth: number,
  outputHeight: number,
  tolerance = 0.5,
): boolean {
  const normalized = normalizeCropArea(crop);
  const widthRatio = outputWidth / normalized.width;
  const heightRatio = outputHeight / normalized.height;
  return Math.abs(widthRatio - heightRatio) <= tolerance;
}

export function applyZoomDelta(
  currentZoom: number,
  delta: number,
  minZoom: number,
  maxZoom: number,
): number {
  return clamp(currentZoom + delta, minZoom, maxZoom);
}

export function applyPanDelta(
  position: { x: number; y: number },
  deltaX: number,
  deltaY: number,
): { x: number; y: number } {
  return { x: position.x + deltaX, y: position.y + deltaY };
}

/** Zoom percentage relative to the fill (cover) zoom of 1. */
export function zoomToPercent(zoom: number, minZoom: number): number {
  if (minZoom <= 0) return 100;
  return Math.round((zoom / minZoom) * 100);
}

export function percentToZoom(percent: number, minZoom: number, maxZoom: number): number {
  return clamp((percent / 100) * minZoom, minZoom, maxZoom);
}

export function isIdentityTransform(
  crop: { x: number; y: number },
  zoom: number,
  rotation: number,
  minZoom: number,
): boolean {
  return (
    Math.abs(crop.x) < 0.5 &&
    Math.abs(crop.y) < 0.5 &&
    Math.abs(zoom - minZoom) < 0.001 &&
    rotation % 360 === 0
  );
}
