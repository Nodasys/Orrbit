import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "../lib/cn.js";
import { pushDismissHandler } from "./dismiss.js";
import { useCommandPaletteStore } from "./palette-store.js";
import { usePaletteItems } from "./search.js";
import { nextListIndex, trapTabKey } from "../lib/focus.js";

export function CommandPalette() {
  const { t } = useTranslation();
  const open = useCommandPaletteStore((s) => s.open);
  const query = useCommandPaletteStore((s) => s.query);
  const setQuery = useCommandPaletteStore((s) => s.setQuery);
  const closePalette = useCommandPaletteStore((s) => s.closePalette);
  const items = usePaletteItems(query);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const listId = useId();

  useEffect(() => {
    if (!open) return;
    previousFocus.current = document.activeElement as HTMLElement | null;
    const timer = window.setTimeout(() => inputRef.current?.focus(), 0);
    const unregister = pushDismissHandler(() => {
      closePalette();
      return true;
    });
    return () => {
      window.clearTimeout(timer);
      unregister();
      previousFocus.current?.focus?.();
    };
  }, [open, closePalette]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, items.length]);

  if (!open) return null;

  const active = items[activeIndex];

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((i) => nextListIndex(i, items.length, "ArrowDown"));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((i) => nextListIndex(i, items.length, "ArrowUp"));
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      setActiveIndex((i) =>
        nextListIndex(i, items.length, event.key as "Home" | "End"),
      );
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (active && !active.disabled) {
        closePalette();
        void active.run();
      }
    }
  };

  let lastGroup = "";

  return (
    <div
      className="fixed inset-0 z-[80] flex items-start justify-center bg-overlay/50 p-4 pt-[12vh]"
      data-orrbit-overlay
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) closePalette();
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={t("commands.palette.title", { defaultValue: "Command palette" })}
        className="w-full max-w-xl overflow-hidden rounded-xl border border-border bg-bg-panel shadow-2xl"
        onKeyDown={(event) => {
          trapTabKey(event.currentTarget, event);
          onKeyDown(event);
        }}
      >
        <div className="border-b border-border px-3 py-2">
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("commands.palette.placeholder", {
              defaultValue: "Search commands, channels, settings…",
            })}
            aria-controls={listId}
            aria-activedescendant={active ? `${listId}-${activeIndex}` : undefined}
            aria-autocomplete="list"
            className="w-full bg-transparent px-2 py-2 text-sm text-content outline-none placeholder:text-content-faint"
          />
        </div>
        <ul
          id={listId}
          role="listbox"
          className="max-h-[min(24rem,50vh)] overflow-y-auto py-1"
        >
          {items.length === 0 ? (
            <li className="px-4 py-6 text-center text-sm text-content-faint">
              {t("commands.palette.empty", { defaultValue: "No matches" })}
            </li>
          ) : (
            items.map((item, index) => {
              const showGroup = item.group !== lastGroup;
              lastGroup = item.group;
              return (
                <li key={item.id} role="presentation">
                  {showGroup && (
                    <div className="px-4 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wide text-content-faint">
                      {item.group}
                    </div>
                  )}
                  <button
                    id={`${listId}-${index}`}
                    type="button"
                    role="option"
                    aria-selected={index === activeIndex}
                    aria-disabled={item.disabled}
                    disabled={item.disabled}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => {
                      if (item.disabled) return;
                      closePalette();
                      void item.run();
                    }}
                    className={cn(
                      "flex w-full items-center gap-3 px-4 py-2 text-left text-sm",
                      index === activeIndex ? "bg-selected text-selected-fg" : "text-content",
                      item.disabled && "cursor-not-allowed opacity-50",
                    )}
                  >
                    <span className="min-w-0 flex-1 truncate font-medium">{item.label}</span>
                    {item.shortcut && (
                      <kbd className="shrink-0 rounded border border-border bg-bg-raised px-1.5 py-0.5 text-[10px] text-content-muted">
                        {item.shortcut}
                      </kbd>
                    )}
                  </button>
                  {item.disabled && item.disabledReason && index === activeIndex && (
                    <p className="px-4 pb-2 text-[11px] text-content-faint">{item.disabledReason}</p>
                  )}
                </li>
              );
            })
          )}
        </ul>
      </div>
    </div>
  );
}
