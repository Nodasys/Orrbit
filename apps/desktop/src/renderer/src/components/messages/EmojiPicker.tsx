import data from "@emoji-mart/data";
import { QUICK_REACTION_EMOJIS } from "@orrbit/shared";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "../../lib/cn.js";

type EmojiMartEmoji = {
  id: string;
  name: string;
  keywords?: string[];
  skins?: Array<{ native: string }>;
  native?: string;
};

type EmojiMartCategory = {
  id: string;
  emojis: string[];
};

type EmojiMartData = {
  categories: EmojiMartCategory[];
  emojis: Record<string, EmojiMartEmoji>;
};

const emojiData = data as EmojiMartData;

const CATEGORY_ORDER = [
  "people",
  "nature",
  "foods",
  "activity",
  "places",
  "objects",
  "symbols",
  "flags",
] as const;

const CATEGORY_I18N: Record<string, string> = {
  people: "emoji.categories.people",
  nature: "emoji.categories.nature",
  foods: "emoji.categories.foods",
  activity: "emoji.categories.activity",
  places: "emoji.categories.places",
  objects: "emoji.categories.objects",
  symbols: "emoji.categories.symbols",
  flags: "emoji.categories.flags",
};

export type EmojiPickerMode = "insert" | "react";

interface EmojiPickerProps {
  mode: EmojiPickerMode;
  recentEmojis?: string[];
  onSelect: (emoji: string) => void;
  onClose?: () => void;
  className?: string;
}

export function EmojiPicker({ mode, recentEmojis = [], onSelect, className }: EmojiPickerProps) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string>("people");

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      const cat = emojiData.categories.find((item) => item.id === category);
      return (cat?.emojis ?? [])
        .map((id) => emojiData.emojis[id]?.skins?.[0]?.native ?? emojiData.emojis[id]?.native)
        .filter((value): value is string => Boolean(value))
        .slice(0, 120);
    }
    return Object.values(emojiData.emojis)
      .filter((emoji) => {
        const haystack = [emoji.name, ...(emoji.keywords ?? [])].join(" ").toLowerCase();
        return haystack.includes(q);
      })
      .map((emoji) => emoji.skins?.[0]?.native ?? emoji.native)
      .filter((value): value is string => Boolean(value))
      .slice(0, 80);
  }, [query, category]);

  const recent = recentEmojis.slice(0, 24);

  return (
    <div
      className={cn(
        "flex w-80 flex-col overflow-hidden rounded-md border border-border bg-bg-panel shadow-xl",
        className,
      )}
    >
      {mode === "react" && (
        <div className="flex gap-1 border-b border-border px-2 py-2">
          {QUICK_REACTION_EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              className="rounded-md px-2 py-1 text-lg hover:bg-bg-hover"
              onClick={() => onSelect(emoji)}
            >
              {emoji}
            </button>
          ))}
        </div>
      )}
      <div className="border-b border-border px-2 py-2">
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t("emoji.search")}
          className="w-full rounded-md border border-border bg-bg px-2 py-1.5 text-sm text-content outline-none focus:border-brand"
        />
      </div>
      {!query && recent.length > 0 && (
        <div className="border-b border-border px-2 py-2">
          <p className="mb-1 text-[11px] font-medium text-content-faint">{t("emoji.recent")}</p>
          <div className="flex flex-wrap gap-1">
            {recent.map((emoji) => (
              <button
                key={emoji}
                type="button"
                className="rounded-md px-1.5 py-1 text-lg hover:bg-bg-hover"
                onClick={() => onSelect(emoji)}
              >
                {emoji}
              </button>
            ))}
          </div>
        </div>
      )}
      {!query && (
        <div className="flex gap-1 overflow-x-auto border-b border-border px-2 py-1.5">
          {CATEGORY_ORDER.map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => setCategory(id)}
              className={cn(
                "shrink-0 rounded-md px-2 py-1 text-[11px]",
                category === id
                  ? "bg-brand/15 text-brand"
                  : "text-content-faint hover:bg-bg-hover hover:text-content",
              )}
            >
              {t(CATEGORY_I18N[id] ?? id)}
            </button>
          ))}
        </div>
      )}
      <div className="grid max-h-56 grid-cols-8 gap-0.5 overflow-y-auto p-2">
        {results.length === 0 ? (
          <p className="col-span-8 py-6 text-center text-xs text-content-faint">
            {t("emoji.noResults")}
          </p>
        ) : (
          results.map((emoji, index) => (
            <button
              key={`${emoji}-${index}`}
              type="button"
              className="rounded-md px-1 py-1 text-lg hover:bg-bg-hover"
              onClick={() => onSelect(emoji)}
            >
              {emoji}
            </button>
          ))
        )}
      </div>
    </div>
  );
}

interface EmojiPickerPopoverProps extends EmojiPickerProps {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  className?: string;
  panelClassName?: string;
}

export function EmojiPickerPopover({
  open,
  onClose,
  children,
  className,
  panelClassName,
  ...props
}: EmojiPickerPopoverProps) {
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    const onPointer = (event: MouseEvent) => {
      if (rootRef.current?.contains(event.target as Node)) return;
      onClose();
    };
    const timer = window.setTimeout(() => {
      window.addEventListener("mousedown", onPointer);
    }, 0);
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("mousedown", onPointer);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  return (
    <div ref={rootRef} className={cn("relative shrink-0", className)}>
      {children}
      {open && (
        <div className={cn("absolute bottom-full left-0 z-30 mb-2", panelClassName)}>
          <EmojiPicker {...props} onClose={onClose} />
        </div>
      )}
    </div>
  );
}
