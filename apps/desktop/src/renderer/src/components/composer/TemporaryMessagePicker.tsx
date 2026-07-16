import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  TEMPORARY_DURATION_PRESETS_SEC,
  type TemporaryPolicyInput,
  type TemporaryPolicyKind,
} from "@orrbit/shared";
import { Icon } from "../ui/Icons.js";
import { cn } from "../../lib/cn.js";

function labelFor(
  value: TemporaryPolicyInput | null,
  t: (key: string, opts?: Record<string, unknown>) => string,
): string {
  if (!value) return t("composer.temporary", { defaultValue: "Temporary" });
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
  return t("composer.expireAfterShort", {
    defaultValue: "{{hours}}h",
    hours,
  });
}

export function TemporaryMessagePicker({
  value,
  allowedKinds,
  enabled,
  onChange,
}: {
  value: TemporaryPolicyInput | null;
  allowedKinds: TemporaryPolicyKind[];
  enabled: boolean;
  onChange: (next: TemporaryPolicyInput | null) => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  if (!enabled || allowedKinds.length === 0) return null;

  const active = Boolean(value);

  return (
    <div className="relative" ref={rootRef}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "app-no-drag inline-flex items-center gap-1 rounded-md p-2 text-content-faint hover:bg-bg-hover hover:text-content",
          active && "bg-brand/15 text-brand hover:bg-brand/20 hover:text-brand",
        )}
        aria-expanded={open}
        aria-label={t("composer.temporary", { defaultValue: "Temporary" })}
        title={labelFor(value, t)}
      >
        <Icon name="timer" size={16} />
        {active && (
          <span className="max-w-[72px] truncate text-[10px] font-medium">
            {labelFor(value, t)}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute bottom-full left-0 z-30 mb-1 w-56 rounded-lg border border-border bg-bg-panel p-2 shadow-lg">
          <p className="mb-1.5 px-1 text-[10px] font-medium uppercase tracking-wide text-content-faint">
            {t("composer.temporary", { defaultValue: "Temporary" })}
          </p>
          <button
            type="button"
            className={cn(
              "w-full rounded-md px-2 py-1.5 text-left text-[12px] hover:bg-bg-hover",
              !value ? "bg-bg-hover text-content" : "text-content-muted",
            )}
            onClick={() => {
              onChange(null);
              setOpen(false);
            }}
          >
            {t("composer.temporaryOff", { defaultValue: "Not temporary" })}
          </button>
          {allowedKinds.includes("view_once") && (
            <button
              type="button"
              className={cn(
                "w-full rounded-md px-2 py-1.5 text-left text-[12px] hover:bg-bg-hover",
                value?.kind === "view_once" ? "bg-bg-hover text-content" : "text-content-muted",
              )}
              onClick={() => {
                onChange({ kind: "view_once" });
                setOpen(false);
              }}
            >
              {t("composer.viewOnce", { defaultValue: "View once (per recipient)" })}
            </button>
          )}
          {allowedKinds.includes("expire_after_duration") &&
            TEMPORARY_DURATION_PRESETS_SEC.map((sec) => (
              <button
                key={`dur-${sec}`}
                type="button"
                className={cn(
                  "w-full rounded-md px-2 py-1.5 text-left text-[12px] hover:bg-bg-hover",
                  value?.kind === "expire_after_duration" && value.durationSec === sec
                    ? "bg-bg-hover text-content"
                    : "text-content-muted",
                )}
                onClick={() => {
                  onChange({ kind: "expire_after_duration", durationSec: sec });
                  setOpen(false);
                }}
              >
                {t("composer.expireAfter", {
                  defaultValue: "Expires in {{hours}}h",
                  hours: sec / 3600,
                })}
              </button>
            ))}
          {allowedKinds.includes("expire_after_first_view") &&
            TEMPORARY_DURATION_PRESETS_SEC.map((sec) => (
              <button
                key={`first-${sec}`}
                type="button"
                className={cn(
                  "w-full rounded-md px-2 py-1.5 text-left text-[12px] hover:bg-bg-hover",
                  value?.kind === "expire_after_first_view" && value.durationSec === sec
                    ? "bg-bg-hover text-content"
                    : "text-content-muted",
                )}
                onClick={() => {
                  onChange({ kind: "expire_after_first_view", durationSec: sec });
                  setOpen(false);
                }}
              >
                {t("composer.expireAfterFirstView", {
                  defaultValue: "After first view · {{hours}}h",
                  hours: sec / 3600,
                })}
              </button>
            ))}
          {value && (
            <p className="mt-1.5 border-t border-border px-1 pt-1.5 text-[10px] text-content-faint">
              {t("composer.temporaryDisclaimer", {
                defaultValue: "Orrbit cannot prevent screenshots or screen recording.",
              })}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
