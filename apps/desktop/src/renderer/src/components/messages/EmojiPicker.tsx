import { QUICK_REACTION_EMOJIS } from "@orrbit/shared";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "../../lib/cn.js";
import { AnchoredPopover } from "../ui/AnchoredPopover.js";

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

/** The full emoji list is large: it is only loaded the first time a picker opens. */
let emojiData: EmojiMartData | null = null;
let emojiDataLoading: Promise<EmojiMartData> | null = null;

function loadEmojiData(): Promise<EmojiMartData> {
  emojiDataLoading ??= import("@emoji-mart/data").then((module) => {
    emojiData = (module.default ?? module) as unknown as EmojiMartData;
    return emojiData;
  });
  return emojiDataLoading;
}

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

const CATEGORY_GLYPH: Record<string, string> = {
  people: "😀",
  nature: "🌿",
  foods: "🍔",
  activity: "⚽",
  places: "✈️",
  objects: "💡",
  symbols: "#️⃣",
  flags: "🏳️",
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
  const searchRef = useRef<HTMLInputElement>(null);
  const [data, setData] = useState<EmojiMartData | null>(emojiData);

  useEffect(() => {
    searchRef.current?.focus();
  }, []);

  useEffect(() => {
    if (data) return;
    let cancelled = false;
    void loadEmojiData().then((loaded) => {
      if (!cancelled) setData(loaded);
    });
    return () => {
      cancelled = true;
    };
  }, [data]);

  const results = useMemo(() => {
    if (!data) return [];
    const q = query.trim().toLowerCase();
    if (!q) {
      const cat = data.categories.find((item) => item.id === category);
      return (cat?.emojis ?? [])
        .map((id) => {
          const emoji = data.emojis[id];
          const native = emoji?.skins?.[0]?.native ?? emoji?.native;
          return native ? { id, native, name: emoji?.name ?? native } : null;
        })
        .filter((value): value is { id: string; native: string; name: string } => Boolean(value))
        .slice(0, 160);
    }
    return Object.values(data.emojis)
      .filter((emoji) => {
        const haystack = [emoji.name, ...(emoji.keywords ?? [])].join(" ").toLowerCase();
        return haystack.includes(q);
      })
      .map((emoji) => {
        const native = emoji.skins?.[0]?.native ?? emoji.native;
        return native ? { id: emoji.id, native, name: emoji.name } : null;
      })
      .filter((value): value is { id: string; native: string; name: string } => Boolean(value))
      .slice(0, 96);
  }, [data, query, category]);

  const recent = recentEmojis.slice(0, 24);

  return (
    <div
      className={cn(
        "flex w-[320px] flex-col overflow-hidden rounded-xl border border-border bg-bg-panel shadow-2xl",
        className,
      )}
    >
      {mode === "react" && (
        <div className="flex gap-0.5 border-b border-border px-2 py-2">
          {QUICK_REACTION_EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              className="rounded-lg px-2 py-1.5 text-lg leading-none hover:bg-bg-hover focus-visible:bg-bg-hover focus-visible:outline-none"
              onClick={() => onSelect(emoji)}
              aria-label={emoji}
            >
              {emoji}
            </button>
          ))}
        </div>
      )}
      <div className="border-b border-border px-2 py-2">
        <input
          ref={searchRef}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t("emoji.search")}
          aria-label={t("emoji.search")}
          className="w-full rounded-lg border border-border bg-bg px-2.5 py-1.5 text-sm text-content outline-none focus:border-brand"
        />
      </div>
      {!query && recent.length > 0 && (
        <div className="border-b border-border px-2 py-2">
          <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-content-faint">
            {t("emoji.recent")}
          </p>
          <div className="flex flex-wrap gap-0.5">
            {recent.map((emoji) => (
              <button
                key={emoji}
                type="button"
                className="rounded-lg px-1.5 py-1 text-lg leading-none hover:bg-bg-hover"
                onClick={() => onSelect(emoji)}
                aria-label={emoji}
              >
                {emoji}
              </button>
            ))}
          </div>
        </div>
      )}
      {!query && (
        <div
          className="flex gap-0.5 overflow-x-auto border-b border-border px-2 py-1.5"
          role="tablist"
          aria-label={t("emoji.categoriesLabel", { defaultValue: "Emoji categories" })}
        >
          {CATEGORY_ORDER.map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={category === id}
              title={t(CATEGORY_I18N[id] ?? id)}
              onClick={() => setCategory(id)}
              className={cn(
                "shrink-0 rounded-md px-2 py-1 text-base leading-none",
                category === id
                  ? "bg-brand/15 text-content"
                  : "text-content-faint hover:bg-bg-hover hover:text-content",
              )}
            >
              <span aria-hidden>{CATEGORY_GLYPH[id]}</span>
              <span className="sr-only">{t(CATEGORY_I18N[id] ?? id)}</span>
            </button>
          ))}
        </div>
      )}
      <div className="grid max-h-60 grid-cols-8 gap-0.5 overflow-y-auto p-2">
        {results.length === 0 ? (
          <p className="col-span-8 py-8 text-center text-xs text-content-faint">
            {t("emoji.noResults")}
          </p>
        ) : (
          results.map((emoji) => (
            <button
              key={emoji.id}
              type="button"
              title={emoji.name}
              aria-label={emoji.name}
              className="rounded-md px-1 py-1 text-lg leading-none hover:bg-bg-hover focus-visible:bg-bg-hover focus-visible:outline-none"
              onClick={() => onSelect(emoji.native)}
            >
              {emoji.native}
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

/** Composer-anchored emoji insert picker (reactions use ReactionPickerHost). */
export function EmojiPickerPopover({
  open,
  onClose,
  children,
  className,
  panelClassName,
  ...props
}: EmojiPickerPopoverProps) {
  const triggerRef = useRef<HTMLDivElement>(null);

  return (
    <div ref={triggerRef} className={cn("relative shrink-0", className)}>
      {children}
      <AnchoredPopover
        open={open}
        onClose={onClose}
        anchorRef={triggerRef}
        preferredSide="top"
        align="start"
        className={cn("border-0 bg-transparent p-0 shadow-none", panelClassName)}
        role="dialog"
        aria-label={props.mode === "react" ? "Reactions" : "Emoji"}
      >
        <EmojiPicker {...props} onClose={onClose} />
      </AnchoredPopover>
    </div>
  );
}
