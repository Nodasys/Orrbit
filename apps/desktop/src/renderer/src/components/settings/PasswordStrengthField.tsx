import { LIMITS } from "@orrbit/shared";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "../../lib/cn.js";

type Zxcvbn = typeof import("zxcvbn");

/** Its dictionaries are large: loaded only when someone types a password. */
let zxcvbnLoading: Promise<Zxcvbn> | null = null;
function loadZxcvbn(): Promise<Zxcvbn> {
  zxcvbnLoading ??= import("zxcvbn").then(
    (module) => ((module as unknown as { default?: Zxcvbn }).default ?? module) as Zxcvbn,
  );
  return zxcvbnLoading;
}

const STRENGTH_KEYS = [
  "security.passwordStrength.veryWeak",
  "security.passwordStrength.weak",
  "security.passwordStrength.medium",
  "security.passwordStrength.strong",
  "security.passwordStrength.excellent",
] as const;

const STRENGTH_COLORS = [
  "bg-danger",
  "bg-orange-500",
  "bg-yellow-500",
  "bg-emerald-500",
  "bg-success",
] as const;

interface PasswordStrengthFieldProps {
  password: string;
  className?: string;
  showHint?: boolean;
}

export function PasswordStrengthField({
  password,
  className,
  showHint = true,
}: PasswordStrengthFieldProps) {
  const { t } = useTranslation();

  const [analysis, setAnalysis] = useState<ReturnType<Zxcvbn> | null>(null);
  useEffect(() => {
    if (!password) {
      setAnalysis(null);
      return;
    }
    let cancelled = false;
    void loadZxcvbn().then((zxcvbn) => {
      if (!cancelled) setAnalysis(zxcvbn(password));
    });
    return () => {
      cancelled = true;
    };
  }, [password]);

  if (!password) return null;

  const score = analysis?.score ?? 0;
  const meetsMin = password.length >= LIMITS.PASSWORD_MIN;
  const labelKey = STRENGTH_KEYS[score] ?? STRENGTH_KEYS[0];
  const barColor = STRENGTH_COLORS[score] ?? STRENGTH_COLORS[0];
  const fillPercent = ((score + 1) / 5) * 100;

  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-content-muted">{t("security.passwordStrength.label")}</span>
        <span
          className={cn(
            "text-xs font-medium",
            score >= 3 ? "text-success" : score >= 2 ? "text-yellow-500" : "text-danger",
          )}
        >
          {t(labelKey)}
        </span>
      </div>
      <div
        className="h-1.5 w-full overflow-hidden rounded-full bg-bg-raised"
        role="meter"
        aria-valuemin={0}
        aria-valuemax={4}
        aria-valuenow={score}
        aria-label={t(labelKey)}
      >
        <div
          className={cn("h-full rounded-full transition-all duration-200", barColor)}
          style={{ width: `${fillPercent}%` }}
        />
      </div>
      {showHint && !meetsMin && (
        <p className="text-xs text-content-muted">
          {t("security.passwordStrength.minLength", { count: LIMITS.PASSWORD_MIN })}
        </p>
      )}
      {analysis?.feedback.warning && (
        <p className="text-xs text-content-muted">{analysis.feedback.warning}</p>
      )}
    </div>
  );
}
