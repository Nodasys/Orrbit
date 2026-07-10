import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { UsernameCheckResult } from "@orrbit/shared";
import { api } from "../../lib/api.js";
import { cn } from "../../lib/cn.js";
import { Input } from "../ui/Input.js";

type CheckState = "idle" | "checking" | "available" | "unavailable" | "invalid" | "unchanged";

interface UsernameFieldProps {
  id?: string;
  label?: string;
  value: string;
  onChange: (value: string) => void;
  onAvailabilityChange?: (available: boolean) => void;
  placeholder?: string;
  autoFocus?: boolean;
  required?: boolean;
  disabled?: boolean;
  debounceMs?: number;
  excludeUsername?: string;
}

export function UsernameField({
  id = "username",
  label,
  value,
  onChange,
  onAvailabilityChange,
  placeholder,
  autoFocus,
  required,
  disabled,
  debounceMs = 300,
  excludeUsername,
}: UsernameFieldProps) {
  const { t } = useTranslation();
  const [checkState, setCheckState] = useState<CheckState>("idle");
  const [result, setResult] = useState<UsernameCheckResult | null>(null);
  const requestId = useRef(0);

  useEffect(() => {
    if (disabled) {
      setCheckState("idle");
      onAvailabilityChange?.(false);
      return;
    }

    const trimmed = value.trim();
    if (!trimmed) {
      setCheckState("idle");
      setResult(null);
      onAvailabilityChange?.(false);
      return;
    }

    if (excludeUsername && trimmed.toLowerCase() === excludeUsername.toLowerCase()) {
      setCheckState("unchanged");
      setResult(null);
      onAvailabilityChange?.(false);
      return;
    }

    setCheckState("checking");
    const currentRequest = ++requestId.current;
    const timer = window.setTimeout(() => {
      void api
        .usernameCheck(trimmed)
        .then((check) => {
          if (currentRequest !== requestId.current) return;
          setResult(check);
          const available = check.available;
          setCheckState(available ? "available" : "unavailable");
          onAvailabilityChange?.(available);
        })
        .catch(() => {
          if (currentRequest !== requestId.current) return;
          setCheckState("invalid");
          setResult(null);
          onAvailabilityChange?.(false);
        });
    }, debounceMs);

    return () => window.clearTimeout(timer);
  }, [value, debounceMs, excludeUsername, onAvailabilityChange, disabled]);

  const statusMessage = (() => {
    switch (checkState) {
      case "checking":
        return t("security.username.checking");
      case "available":
        return t("security.username.available");
      case "unchanged":
        return t("security.username.unchanged");
      case "unavailable":
        return result?.reason
          ? t(`security.username.reasons.${result.reason}`, {
              defaultValue: t("security.username.unavailable"),
            })
          : t("security.username.unavailable");
      case "invalid":
        return t("security.username.checkFailed");
      default:
        return null;
    }
  })();

  const statusColor =
    checkState === "available"
      ? "text-success"
      : checkState === "unchanged"
        ? "text-content-muted"
        : checkState === "checking"
        ? "text-content-muted"
        : checkState === "idle"
          ? ""
          : "text-danger";

  return (
    <div className="flex flex-col gap-2">
      <Input
        id={id}
        label={label}
        placeholder={placeholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        autoFocus={autoFocus}
        required={required}
        disabled={disabled}
        autoComplete="username"
        spellCheck={false}
      />
      {statusMessage && (
        <p className={cn("text-xs", statusColor)} role="status" aria-live="polite">
          {statusMessage}
        </p>
      )}
      {result?.suggestions && result.suggestions.length > 0 && checkState === "unavailable" && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-content-muted">{t("security.username.suggestions")}</span>
          {result.suggestions.map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              onClick={() => onChange(suggestion)}
              className="rounded-md border border-border bg-bg-raised px-2 py-0.5 text-xs text-brand hover:border-brand hover:bg-brand/10"
            >
              {suggestion}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
