import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import {
  type AnchoredPopoverPosition,
  computeAnchoredPosition,
  type PopoverAlign,
  type PopoverSide,
  rectFromElement,
} from "../../lib/anchored-popover.js";
import { cn } from "../../lib/cn.js";

interface AnchoredPopoverProps {
  open: boolean;
  onClose: () => void;
  anchorRef: React.RefObject<HTMLElement | null>;
  preferredSide?: PopoverSide;
  align?: PopoverAlign;
  offset?: number;
  className?: string;
  role?: string;
  "aria-label"?: string;
  children: ReactNode;
  /** Keep open when interacting with these extra roots (e.g. nested menus). */
  trapRefs?: Array<React.RefObject<HTMLElement | null>>;
}

/**
 * Portaled, collision-aware popover anchored to a trigger element.
 * Only one consumer should own `open` for a given interaction family.
 */
export function AnchoredPopover({
  open,
  onClose,
  anchorRef,
  preferredSide = "bottom",
  align = "start",
  offset = 8,
  className,
  role = "menu",
  "aria-label": ariaLabel,
  children,
  trapRefs = [],
}: AnchoredPopoverProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<AnchoredPopoverPosition>({
    left: 0,
    top: 0,
    side: preferredSide,
  });

  const reposition = () => {
    const anchorEl = anchorRef.current;
    const panelEl = panelRef.current;
    if (!anchorEl || !panelEl) return;
    setPosition(
      computeAnchoredPosition({
        anchor: rectFromElement(anchorEl),
        popoverWidth: panelEl.offsetWidth,
        popoverHeight: panelEl.offsetHeight,
        preferredSide,
        align,
        offset,
      }),
    );
  };

  useLayoutEffect(() => {
    if (!open) return;
    reposition();
    // ponytail: measure once when opened; resize/scroll listeners reposition
  }, [open, preferredSide, align, offset]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    };
    const onPointer = (event: MouseEvent) => {
      const target = event.target as Node;
      if (panelRef.current?.contains(target)) return;
      if (anchorRef.current?.contains(target)) return;
      if (trapRefs.some((ref) => ref.current?.contains(target))) return;
      onClose();
    };
    const onViewportChange = () => reposition();
    const timer = window.setTimeout(() => window.addEventListener("mousedown", onPointer), 0);
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", onViewportChange);
    window.addEventListener("scroll", onViewportChange, true);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("mousedown", onPointer);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onViewportChange);
      window.removeEventListener("scroll", onViewportChange, true);
    };
  }, [open, onClose, anchorRef, trapRefs]);

  if (!open || typeof document === "undefined") return null;

  const style: CSSProperties = {
    left: position.left,
    top: position.top,
  };

  return createPortal(
    <div
      ref={panelRef}
      role={role}
      aria-label={ariaLabel}
      style={style}
      className={cn(
        "fixed z-[110] rounded-lg border border-border bg-bg-panel shadow-2xl outline-none",
        className,
      )}
      data-popover-side={position.side}
    >
      {children}
    </div>,
    document.body,
  );
}
