import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cn } from "../../lib/cn.js";
import { nextListIndex } from "../../lib/focus.js";
import { type ContextMenuEntry, useContextMenuStore } from "../../store/contextMenu.js";

let previousFocus: HTMLElement | null = null;

function clampPosition(x: number, y: number, width: number, height: number) {
  const margin = 8;
  const maxX = Math.max(margin, window.innerWidth - width - margin);
  const maxY = Math.max(margin, window.innerHeight - height - margin);
  return {
    x: Math.min(Math.max(x, margin), maxX),
    y: Math.min(Math.max(y, margin), maxY),
  };
}

export function ContextMenuRoot() {
  const menu = useContextMenuStore((state) => state.menu);
  const close = useContextMenuStore((state) => state.close);
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ x: 0, y: 0 });

  useLayoutEffect(() => {
    if (!menu || !ref.current) return;
    setPosition(clampPosition(menu.x, menu.y, ref.current.offsetWidth, ref.current.offsetHeight));
  }, [menu]);

  useEffect(() => {
    if (!menu) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        close();
        previousFocus?.focus();
        return;
      }
      if (
        event.key === "ArrowDown" ||
        event.key === "ArrowUp" ||
        event.key === "Home" ||
        event.key === "End"
      ) {
        const items = [
          ...(ref.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])') ??
            []),
        ];
        if (items.length === 0) return;
        event.preventDefault();
        const currentIndex = Math.max(0, items.indexOf(document.activeElement as HTMLElement));
        items[nextListIndex(currentIndex, items.length, event.key)]?.focus();
      }
    };
    const onPointer = (event: MouseEvent) => {
      if (ref.current?.contains(event.target as Node)) return;
      close();
    };
    const onScroll = () => close();
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onPointer);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", close);
    const timer = window.setTimeout(
      () => ref.current?.querySelector<HTMLElement>('[role="menuitem"]:not([disabled])')?.focus(),
      0,
    );
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onPointer);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", close);
      previousFocus?.focus();
    };
  }, [menu, close]);

  if (!menu) return null;

  const hasReactions = menu.items.some((item) => item.type === "reactions");

  return createPortal(
    <div
      ref={ref}
      className={cn(
        "fixed z-[120] min-w-[180px] rounded-md border border-border bg-bg-panel p-1 shadow-2xl",
        hasReactions ? "max-w-[280px]" : "max-w-[240px]",
      )}
      style={{ left: position.x, top: position.y }}
      role="menu"
      onContextMenu={(event) => event.preventDefault()}
    >
      {menu.items.map((item, index) => (
        <ContextMenuRow key={`${item.type}-${index}`} item={item} onClose={close} />
      ))}
    </div>,
    document.body,
  );
}

function ContextMenuRow({ item, onClose }: { item: ContextMenuEntry; onClose: () => void }) {
  if (item.type === "separator") {
    return <div className="my-1 border-t border-border" role="separator" />;
  }

  if (item.type === "reactions") {
    return (
      <div className="px-1.5 py-1">
        {item.label && (
          <p className="mb-1 px-0.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-content-faint">
            {item.label}
          </p>
        )}
        <div className="flex items-center gap-0.5" role="group" aria-label={item.label}>
          {item.emojis.map((entry) => (
            <button
              key={entry.emoji}
              type="button"
              role="menuitem"
              title={entry.emoji}
              onClick={() => {
                entry.onClick();
                onClose();
              }}
              className="flex h-8 w-8 items-center justify-center rounded-md text-base transition-colors hover:bg-bg-hover"
            >
              {entry.emoji}
            </button>
          ))}
        </div>
      </div>
    );
  }

  if (item.type === "group") {
    return (
      <div className="px-2 py-1">
        {item.label && (
          <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-content-faint">
            {item.label}
          </p>
        )}
        <div className="space-y-0.5">
          {item.items.map((child, index) => (
            <ContextMenuRow key={`${child.type}-${index}`} item={child} onClose={onClose} />
          ))}
        </div>
      </div>
    );
  }

  return (
    <button
      type="button"
      role="menuitem"
      disabled={item.disabled}
      onClick={() => {
        if (item.disabled) return;
        item.onClick();
        onClose();
      }}
      className={cn(
        "flex w-full items-center rounded px-2 py-1.5 text-left text-[12px] transition-colors",
        item.disabled
          ? "cursor-not-allowed text-content-faint opacity-50"
          : item.danger
            ? "text-danger hover:bg-danger/10"
            : "text-content-muted hover:bg-bg-hover hover:text-content",
      )}
    >
      {item.label}
    </button>
  );
}

export function openContextMenu(event: React.MouseEvent, items: ContextMenuEntry[]): void {
  event.preventDefault();
  event.stopPropagation();
  previousFocus = document.activeElement as HTMLElement | null;
  useContextMenuStore.getState().open(event.clientX, event.clientY, items);
}

/** Open a menu as a dropdown under its trigger (click, keyboard) instead of at the pointer. */
export function openDropdownMenu(trigger: HTMLElement, items: ContextMenuEntry[]): void {
  previousFocus = trigger;
  const rect = trigger.getBoundingClientRect();
  useContextMenuStore.getState().open(rect.left, rect.bottom + 4, items);
}
