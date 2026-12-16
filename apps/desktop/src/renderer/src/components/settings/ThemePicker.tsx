import { useTranslation } from "react-i18next";
import type { AppearanceMode } from "../../../../preload/bridge-types.js";
import { cn } from "../../lib/cn.js";
import {
  getThemeTokens,
  THEME_DEFINITIONS,
  type ThemeId,
  type ThemeTokens,
} from "../../lib/themes.js";
import { Icon } from "../ui/Icons.js";

const SYSTEM_OPTION = {
  id: "system" as const,
  labelKey: "settings.themes.system",
  label: "System",
};

function PreviewMini({ tokens, label }: { tokens: ThemeTokens; label: string }) {
  // Tokens are "r g b" triplets — modern space-separated rgb() syntax (not commas).
  const rgb = (v: string, a = 1) => `rgb(${v} / ${a})`;
  return (
    <div
      className="overflow-hidden rounded-lg border"
      style={{
        borderColor: rgb(tokens.border),
        background: rgb(tokens.bg),
        color: rgb(tokens.content),
      }}
      aria-hidden
    >
      <div className="flex h-[64px]">
        <div
          className="flex w-7 flex-col gap-1 border-r p-1"
          style={{
            background: rgb(tokens.bgSidebar),
            borderColor: rgb(tokens.borderSubtle),
          }}
        >
          <div className="h-2.5 w-2.5 rounded-sm" style={{ background: rgb(tokens.brand) }} />
          <div className="h-2.5 w-2.5 rounded-sm" style={{ background: rgb(tokens.bgHover) }} />
        </div>
        <div
          className="flex w-14 flex-col gap-1 border-r p-1.5"
          style={{
            background: rgb(tokens.bgSidebar),
            borderColor: rgb(tokens.border),
          }}
        >
          <div
            className="rounded px-1 py-0.5 text-[7px] font-medium leading-tight"
            style={{
              background: rgb(tokens.selected),
              color: rgb(tokens.selectedFg),
            }}
          >
            #general
          </div>
          <div
            className="px-1 text-[7px] leading-tight"
            style={{ color: rgb(tokens.contentMuted) }}
          >
            #random
          </div>
          <div
            className="mt-auto h-1.5 w-1.5 rounded-full"
            style={{ background: rgb(tokens.unread) }}
          />
        </div>
        <div className="flex min-w-0 flex-1 flex-col p-1.5" style={{ background: rgb(tokens.bg) }}>
          <div
            className="mb-1 text-[7px] leading-tight"
            style={{ color: rgb(tokens.contentMuted) }}
          >
            {label}
          </div>
          <div
            className="mb-1 rounded px-1.5 py-1 text-[7px] leading-tight"
            style={{ background: rgb(tokens.bgRaised), color: rgb(tokens.content) }}
          >
            Hey — theme preview
          </div>
          <div className="mt-auto flex items-center gap-1">
            <div
              className="h-3 flex-1 rounded border"
              style={{
                background: rgb(tokens.bgRaised),
                borderColor: rgb(tokens.border),
              }}
            />
            <div
              className="h-3 rounded px-1 text-[6px] font-semibold leading-3"
              style={{ background: rgb(tokens.brand), color: rgb(tokens.brandFg) }}
            >
              Send
            </div>
            <div
              className="h-3 min-w-3 rounded-full px-0.5 text-center text-[6px] font-bold leading-3"
              style={{ background: rgb(tokens.brand), color: rgb(tokens.brandFg) }}
            >
              3
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function ThemePicker({
  value,
  onChange,
}: {
  value: AppearanceMode;
  onChange: (appearance: AppearanceMode) => void;
}) {
  const { t } = useTranslation();
  const prefersDark =
    typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches;

  const options: Array<{ id: ThemeId; labelKey: string; label: string }> = [
    SYSTEM_OPTION,
    ...THEME_DEFINITIONS,
  ];

  return (
    <div className="border-b border-border-subtle px-[18px] py-4">
      <p className="text-[14px] font-medium text-content">
        {t("settings.theme", { defaultValue: "Theme" })}
      </p>
      <p className="mb-3 mt-0.5 text-[12.5px] text-content-faint">
        {t("settings.appearance.themeHint", {
          defaultValue: "Applies instantly on this device. System follows your OS appearance.",
        })}
      </p>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(168px,1fr))] gap-2.5">
        {options.map((theme) => {
          const tokens = getThemeTokens(theme.id, prefersDark);
          const selected = value === theme.id;
          return (
            <button
              key={theme.id}
              type="button"
              onClick={() => onChange(theme.id)}
              className={cn(
                "group rounded-xl border p-1.5 text-left transition-[border-color,background-color,transform] duration-150 hover:-translate-y-0.5",
                "focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/60",
                selected
                  ? "border-brand bg-brand/[0.08] ring-1 ring-brand/40"
                  : "border-border-subtle bg-bg hover:border-border",
              )}
              aria-pressed={selected}
            >
              <PreviewMini
                tokens={tokens}
                label={t(theme.labelKey, { defaultValue: theme.label })}
              />
              <div className="mt-1.5 flex items-center justify-between gap-2 px-1 pb-0.5">
                <span
                  className={cn(
                    "truncate text-[12.5px] font-medium",
                    selected ? "text-content" : "text-content-muted group-hover:text-content",
                  )}
                >
                  {t(theme.labelKey, { defaultValue: theme.label })}
                </span>
                {selected ? (
                  <span className="flex h-4 w-4 shrink-0 animate-pop-in items-center justify-center rounded-full bg-brand text-brand-fg">
                    <Icon name="check" size={10} strokeWidth={3} />
                  </span>
                ) : (
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ background: `rgb(${tokens.brand})` }}
                    aria-hidden
                  />
                )}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
