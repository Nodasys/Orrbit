import {
  TEMPORARY_DURATION_PRESETS_SEC,
  type TemporaryPolicyInput,
  type TemporaryPolicyKind,
} from "@orrbit/shared";
import { useTranslation } from "react-i18next";
import { cn } from "../../lib/cn.js";
import { Icon } from "../ui/Icons.js";

type Translate = (key: string, opts?: Record<string, unknown>) => string;

/** Compact label for a temporary policy, used on the composer chip. */
export function temporaryLabel(value: TemporaryPolicyInput, t: Translate): string {
  if (value.kind === "view_once") {
    return t("composer.viewOnceShort", { defaultValue: "View once" });
  }
  const hours = (value.durationSec ?? 0) / 3600;
  if (value.kind === "expire_after_first_view") {
    return t("composer.expireAfterFirstViewShort", {
      defaultValue: "{{hours}}h after view",
      hours,
    });
  }
  return t("composer.expireAfterShort", { defaultValue: "{{hours}}h", hours });
}

function same(a: TemporaryPolicyInput | null, b: TemporaryPolicyInput | null): boolean {
  if (!a || !b) return a === b;
  return a.kind === b.kind && (a.durationSec ?? null) === (b.durationSec ?? null);
}

/** Sub-panel of the composer "more" menu: make the message disappear. */
export function TemporaryMessagePanel({
  value,
  allowedKinds,
  onChange,
}: {
  value: TemporaryPolicyInput | null;
  allowedKinds: TemporaryPolicyKind[];
  onChange: (next: TemporaryPolicyInput | null) => void;
}) {
  const { t } = useTranslation();

  const options: Array<{ key: string; label: string; policy: TemporaryPolicyInput | null }> = [
    {
      key: "off",
      label: t("composer.temporaryOff", { defaultValue: "Not temporary" }),
      policy: null,
    },
  ];
  if (allowedKinds.includes("view_once")) {
    options.push({
      key: "view_once",
      label: t("composer.viewOnce", { defaultValue: "View once (per recipient)" }),
      policy: { kind: "view_once" },
    });
  }
  if (allowedKinds.includes("expire_after_duration")) {
    for (const sec of TEMPORARY_DURATION_PRESETS_SEC) {
      options.push({
        key: `dur-${sec}`,
        label: t("composer.expireAfter", {
          defaultValue: "Expires in {{hours}}h",
          hours: sec / 3600,
        }),
        policy: { kind: "expire_after_duration", durationSec: sec },
      });
    }
  }
  if (allowedKinds.includes("expire_after_first_view")) {
    for (const sec of TEMPORARY_DURATION_PRESETS_SEC) {
      options.push({
        key: `first-${sec}`,
        label: t("composer.expireAfterFirstView", {
          defaultValue: "After first view · {{hours}}h",
          hours: sec / 3600,
        }),
        policy: { kind: "expire_after_first_view", durationSec: sec },
      });
    }
  }

  return (
    <div>
      <div className="max-h-64 space-y-0.5 overflow-y-auto">
        {options.map((option) => {
          const selected = same(value, option.policy);
          return (
            <button
              key={option.key}
              type="button"
              role="menuitemradio"
              aria-checked={selected}
              className={cn(
                "flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13px] transition-colors hover:bg-bg-hover",
                selected ? "text-brand" : "text-content",
              )}
              onClick={() => onChange(option.policy)}
            >
              <span className="min-w-0 flex-1 truncate">{option.label}</span>
              {selected && <Icon name="check" size={14} className="shrink-0" />}
            </button>
          );
        })}
      </div>
      <p className="mt-1 border-t border-border-subtle px-2.5 pt-2 text-[11px] leading-4 text-content-faint">
        {t("composer.temporaryDisclaimer", {
          defaultValue: "Orrbit cannot prevent screenshots or screen recording.",
        })}
      </p>
    </div>
  );
}
