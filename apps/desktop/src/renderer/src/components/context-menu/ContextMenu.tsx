import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useContextMenuStore, type ContextMenuEntry } from "../../store/contextMenu.js";
import { cn } from "../../lib/cn.js";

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
      if (event.key === "Escape") close();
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
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onPointer);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", close);
    };
  }, [menu, close]);

  if (!menu) return null;

  return createPortal(
    <div
      ref={ref}
      className="fixed z-[120] min-w-[180px] max-w-[240px] rounded-md border border-border bg-bg-panel p-1 shadow-2xl"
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

function ContextMenuRow({
  item,
  onClose,
}: {
  item: ContextMenuEntry;
  onClose: () => void;
}) {
  if (item.type === "separator") {
    return <div className="my-1 border-t border-border" role="separator" />;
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

export function openContextMenu(
  event: React.MouseEvent,
  items: ContextMenuEntry[],
): void {
  event.preventDefault();
  event.stopPropagation();
  useContextMenuStore.getState().open(event.clientX, event.clientY, items);
}
