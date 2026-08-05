export type PopoverSide = "top" | "bottom" | "left" | "right";
export type PopoverAlign = "start" | "center" | "end";

export interface AnchorRect {
  x: number;
  y: number;
  width: number;
  height: number;
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface AnchoredPopoverPosition {
  left: number;
  top: number;
  side: PopoverSide;
}

export interface ComputeAnchoredPositionOptions {
  anchor: AnchorRect;
  popoverWidth: number;
  popoverHeight: number;
  preferredSide?: PopoverSide;
  align?: PopoverAlign;
  offset?: number;
  margin?: number;
  viewportWidth?: number;
  viewportHeight?: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function alignMainAxis(
  anchorStart: number,
  anchorSize: number,
  popoverSize: number,
  align: PopoverAlign,
): number {
  if (align === "end") return anchorStart + anchorSize - popoverSize;
  if (align === "center") return anchorStart + (anchorSize - popoverSize) / 2;
  return anchorStart;
}

/**
 * Collision-aware placement for menus/popovers.
 * Prefers `preferredSide`, flips when space is insufficient, then clamps into the viewport.
 */
export function computeAnchoredPosition(
  options: ComputeAnchoredPositionOptions,
): AnchoredPopoverPosition {
  const {
    anchor,
    popoverWidth,
    popoverHeight,
    preferredSide = "bottom",
    align = "start",
    offset = 8,
    margin = 8,
    viewportWidth = typeof window !== "undefined" ? window.innerWidth : 1280,
    viewportHeight = typeof window !== "undefined" ? window.innerHeight : 720,
  } = options;

  const space = {
    top: anchor.top - margin,
    bottom: viewportHeight - anchor.bottom - margin,
    left: anchor.left - margin,
    right: viewportWidth - anchor.right - margin,
  };

  const opposite: Record<PopoverSide, PopoverSide> = {
    top: "bottom",
    bottom: "top",
    left: "right",
    right: "left",
  };

  let side = preferredSide;
  const needsFlip =
    (side === "top" && space.top < popoverHeight && space.bottom >= popoverHeight) ||
    (side === "bottom" && space.bottom < popoverHeight && space.top >= popoverHeight) ||
    (side === "left" && space.left < popoverWidth && space.right >= popoverWidth) ||
    (side === "right" && space.right < popoverWidth && space.left >= popoverWidth);
  if (needsFlip) side = opposite[side];

  let left = 0;
  let top = 0;
  if (side === "top" || side === "bottom") {
    left = alignMainAxis(anchor.left, anchor.width, popoverWidth, align);
    top = side === "bottom" ? anchor.bottom + offset : anchor.top - popoverHeight - offset;
  } else {
    top = alignMainAxis(anchor.top, anchor.height, popoverHeight, align);
    left = side === "right" ? anchor.right + offset : anchor.left - popoverWidth - offset;
  }

  left = clamp(left, margin, Math.max(margin, viewportWidth - popoverWidth - margin));
  top = clamp(top, margin, Math.max(margin, viewportHeight - popoverHeight - margin));

  return { left, top, side };
}

export function rectFromElement(element: Element): AnchorRect {
  const rect = element.getBoundingClientRect();
  return {
    x: rect.x,
    y: rect.y,
    width: rect.width,
    height: rect.height,
    top: rect.top,
    right: rect.right,
    bottom: rect.bottom,
    left: rect.left,
  };
}

export function rectFromPoint(x: number, y: number, size = 1): AnchorRect {
  return { x, y, width: size, height: size, top: y, right: x + size, bottom: y + size, left: x };
}
