import { type KeyboardEvent, type PointerEvent, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "../../lib/cn.js";
import {
  PANEL_BOUNDS,
  type ResizablePanelId,
  usePanelWidth,
  usePanelWidthStore,
} from "../../store/panelWidths.js";

interface PanelResizeHandleProps {
  panel: ResizablePanelId;
  /** Which edge of the panel the handle sits on: dragging away from the panel widens it. */
  edge: "left" | "right";
  label?: string;
}

const KEY_STEP = 16;

/**
 * Thin draggable edge for a side panel. Drag to resize, double-click to restore the default
 * width, or focus it and use the arrow keys. Widths persist per panel.
 */
export function PanelResizeHandle({ panel, edge, label }: PanelResizeHandleProps) {
  const { t } = useTranslation();
  const width = usePanelWidth(panel);
  const setWidth = usePanelWidthStore((s) => s.setWidth);
  const resetWidth = usePanelWidthStore((s) => s.resetWidth);
  const drag = useRef<{ startX: number; startWidth: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const bounds = PANEL_BOUNDS[panel];

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Capture is best-effort; moves still arrive while the pointer stays over the handle.
    }
    drag.current = { startX: event.clientX, startWidth: width };
    setDragging(true);
    document.documentElement.classList.add("is-resizing-panel");
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const state = drag.current;
    if (!state) return;
    const delta = event.clientX - state.startX;
    setWidth(panel, state.startWidth + (edge === "right" ? delta : -delta));
  };

  const endDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    drag.current = null;
    setDragging(false);
    document.documentElement.classList.remove("is-resizing-panel");
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const grow = edge === "right" ? "ArrowRight" : "ArrowLeft";
    const shrink = edge === "right" ? "ArrowLeft" : "ArrowRight";
    if (event.key === grow || event.key === shrink) {
      event.preventDefault();
      setWidth(panel, width + (event.key === grow ? KEY_STEP : -KEY_STEP));
    } else if (event.key === "Home") {
      event.preventDefault();
      setWidth(panel, bounds.min);
    } else if (event.key === "End") {
      event.preventDefault();
      setWidth(panel, bounds.max);
    } else if (event.key === "Enter") {
      event.preventDefault();
      resetWidth(panel);
    }
  };

  return (
    // biome-ignore lint/a11y/useSemanticElements: a focusable separator is the ARIA pattern for splitters.
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label ?? t("layout.resizePanel")}
      aria-valuemin={bounds.min}
      aria-valuemax={bounds.max}
      aria-valuenow={width}
      tabIndex={0}
      title={t("layout.resizeHint")}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onDoubleClick={() => resetWidth(panel)}
      onKeyDown={onKeyDown}
      className={cn(
        "app-no-drag group/resize absolute inset-y-0 z-30 w-2 cursor-col-resize touch-none outline-none",
        edge === "right" ? "-right-1" : "-left-1",
      )}
    >
      <span
        aria-hidden
        className={cn(
          "absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 rounded-full bg-brand opacity-0 transition-opacity duration-150",
          "group-hover/resize:opacity-60 group-focus-visible/resize:opacity-100",
          dragging && "opacity-100",
        )}
      />
    </div>
  );
}
