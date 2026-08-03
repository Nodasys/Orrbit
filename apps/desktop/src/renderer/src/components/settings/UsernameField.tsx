import type { UsernameCheckResult } from "@orrbit/shared";
import { validateUsernameFormat } from "@orrbit/shared";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../lib/api.js";
import { cn } from "../../lib/cn.js";
import { Input } from "../ui/Input.js";

type UsernameAvailabilityState =
  | "idle"
  | "invalid"
  | "waiting"
  | "checking"
  | "available"
  | "unavailable"
  | "error";

interface UsernameFieldProps {
  id?: string;
  label?: string;
  value: string;
  onChange: (value: string) => void;
  onAvailabilityChange?: (available: boolean) => void;
  onStateChange?: (state: UsernameAvailabilityState) => void;
  placeholder?: string;
  autoFocus?: boolean;
  required?: boolean;
  disabled?: boolean;
  debounceMs?: number;
  excludeUsername?: string;
  serverError?: string | null;
}

export function UsernameField({
  id = "username",
  label,
  value,
  onChange,
  onAvailabilityChange,
  onStateChange,
  placeholder,
  autoFocus,
  required,
  disabled,
  debounceMs = 300,
  excludeUsername,
  serverError = null,
}: UsernameFieldProps) {
  const { t } = useTranslation();
  const [state, setState] = useState<UsernameAvailabilityState>("idle");
  const [result, setResult] = useState<UsernameCheckResult | null>(null);
  const requestId = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    onStateChange?.(state);
  }, [state, onStateChange]);

  useEffect(() => {
    if (disabled) {
      abortRef.current?.abort();
      setState("idle");
      setResult(null);
      onAvailabilityChange?.(false);
      return;
    }

    const trimmed = value.trim();
    if (!trimmed) {
      abortRef.current?.abort();
      setState("idle");
      setResult(null);
      onAvailabilityChange?.(false);
      return;
    }

    if (excludeUsername && trimmed === excludeUsername) {
      abortRef.current?.abort();
      setState("idle");
      setResult(null);
      onAvailabilityChange?.(false);
      return;
    }

    const localValidation = validateUsernameFormat(trimmed);
    if (!localValidation.valid) {
      abortRef.current?.abort();
      setState("invalid");
      setResult({
        valid: false,
        available: false,
        username: trimmed,
        normalizedUsername: trimmed,
        reason: localValidation.reason ?? "INVALID_USERNAME",
      });
      onAvailabilityChange?.(false);
      return;
    }

    setState("waiting");
    onAvailabilityChange?.(false);
    const currentRequest = ++requestId.current;
    const timer = window.setTimeout(() => {
      if (currentRequest !== requestId.current) return;

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setState("checking");

      void api
        .usernameCheck(trimmed, controller.signal)
        .then((check) => {
          if (currentRequest !== requestId.current || controller.signal.aborted) return;
          setResult(check);
          if (!check.valid) {
            setState("invalid");
            onAvailabilityChange?.(false);
            return;
          }
          if (check.available) {
            setState("available");
            onAvailabilityChange?.(true);
            return;
          }
          setState("unavailable");
          onAvailabilityChange?.(false);
        })
        .catch((error: unknown) => {
          if (currentRequest !== requestId.current || controller.signal.aborted) return;
          if (error instanceof DOMException && error.name === "AbortError") return;
          setState("error");
          setResult(null);
          onAvailabilityChange?.(false);
        });
    }, debounceMs);

    return () => {
      window.clearTimeout(timer);
      abortRef.current?.abort();
    };
  }, [value, debounceMs, excludeUsername, onAvailabilityChange, disabled]);

  const statusMessage = (() => {
    if (serverError) return serverError;

    switch (state) {
      case "checking":
      case "waiting":
        return t("security.username.checking");
      case "available":
        return t("security.username.available");
      case "unavailable":
        return result?.reason === "USERNAME_ALREADY_USED"
          ? t("security.username.reasons.USERNAME_ALREADY_USED")
          : t("security.username.unavailable");
      case "invalid":
        if (result?.reason === "USERNAME_TOO_SHORT" || result?.reason === "USERNAME_TOO_LONG") {
          return t("security.username.lengthHint");
        }
        return t("security.username.reasons.INVALID_USERNAME");
      case "error":
        return t("security.username.checkFailedRetry");
      default:
        return null;
    }
  })();

  const statusColor = (() => {
    if (serverError) return "text-danger";
    switch (state) {
      case "available":
        return "text-success";
      case "checking":
      case "waiting":
        return "text-content-muted";
      case "error":
        return "text-warning";
      case "idle":
        return "";
      default:
        return "text-danger";
    }
  })();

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
      {!serverError &&
        result?.suggestions &&
        result.suggestions.length > 0 &&
        state === "unavailable" && (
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
