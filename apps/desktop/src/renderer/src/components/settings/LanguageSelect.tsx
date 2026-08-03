import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { pushDismissHandler } from "../../commands/dismiss.js";
import { cn } from "../../lib/cn.js";
import { selectFieldClass } from "../../lib/fieldStyles.js";
import { Icon } from "../ui/Icons.js";
import { FlagIcon } from "./FlagIcon.js";

const LANGUAGES = [
  { value: "en" as const, labelKey: "settings.english" },
  { value: "fr" as const, labelKey: "settings.french" },
];

export function LanguageSelect({
  value,
  onChange,
  disabled,
  className,
  showHint = true,
}: {
  value: "en" | "fr";
  onChange: (language: "en" | "fr") => void;
  disabled?: boolean;
  className?: string;
  showHint?: boolean;
}) {
  const { t } = useTranslation();
  const id = useId();
  const listId = `${id}-list`;
  const rootRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const selected = LANGUAGES.find((language) => language.value === value) ?? {
    value: "en" as const,
    labelKey: "settings.english",
  };

  useEffect(() => {
    if (!open) return;
    return pushDismissHandler(() => {
      setOpen(false);
      return true;
    });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  return (
    <div className={cn("w-full max-w-xs", className)} ref={rootRef}>
      <div className="relative">
        <button
          type="button"
          id={id}
          disabled={disabled}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={listId}
          aria-label={t("settings.language")}
          onClick={() => setOpen((current) => !current)}
          className={cn(
            selectFieldClass,
            "flex min-h-9 w-full items-center gap-2 truncate bg-bg py-1.5 pl-2.5 pr-8 text-left text-sm leading-5 disabled:cursor-not-allowed disabled:opacity-60",
          )}
        >
          <FlagIcon locale={value} />
          <span className="truncate">{t(selected.labelKey)}</span>
        </button>
        <Icon
          name="chevron"
          size={14}
          className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rotate-90 text-content-faint"
        />
        {open && (
          <ul
            id={listId}
            role="listbox"
            aria-labelledby={id}
            className="absolute left-0 right-0 z-40 mt-1 overflow-hidden rounded-md border border-border bg-bg-panel py-1 shadow-lg"
          >
            {LANGUAGES.map((language) => {
              const isSelected = language.value === value;
              return (
                <li key={language.value} role="presentation">
                  <button
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    className={cn(
                      "flex w-full items-center gap-2 px-2.5 py-2 text-left text-sm text-content hover:bg-bg-hover",
                      isSelected && "bg-bg-hover",
                    )}
                    onClick={() => {
                      onChange(language.value);
                      setOpen(false);
                    }}
                  >
                    <FlagIcon locale={language.value} />
                    <span>{t(language.labelKey)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {showHint && (
        <p className="mt-1.5 text-xs text-content-faint">{t("settings.languageHint")}</p>
      )}
    </div>
  );
}
