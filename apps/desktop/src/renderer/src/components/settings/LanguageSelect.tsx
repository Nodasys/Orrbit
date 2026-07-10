import { useId } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "../../lib/cn.js";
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

  return (
    <div className={cn("w-full max-w-xs", className)}>
      <div className="relative">
        <div className="pointer-events-none absolute left-2.5 top-1/2 z-10 -translate-y-1/2">
          <FlagIcon locale={value} />
        </div>
        <select
          id={id}
          value={value}
          disabled={disabled}
          aria-label={t("settings.language")}
          onChange={(event) => onChange(event.target.value as "en" | "fr")}
          className={cn(
            "h-9 w-full appearance-none rounded-md border border-border bg-bg py-0 pl-10 pr-8 text-sm text-content",
            "focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand",
            disabled && "cursor-not-allowed opacity-60",
          )}
        >
          {LANGUAGES.map((language) => (
            <option key={language.value} value={language.value}>
              {t(language.labelKey)}
            </option>
          ))}
        </select>
        <Icon
          name="chevron"
          size={14}
          className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rotate-90 text-content-faint"
        />
      </div>
      {showHint && (
        <p className="mt-1.5 text-xs text-content-faint">{t("settings.languageHint")}</p>
      )}
    </div>
  );
}
