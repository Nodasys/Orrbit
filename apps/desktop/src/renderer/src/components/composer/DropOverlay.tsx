import { useTranslation } from "react-i18next";
import { cn } from "../../lib/cn.js";

export function DropOverlay({ active, targetLabel }: { active: boolean; targetLabel: string }) {
  const { t } = useTranslation();
  if (!active) return null;

  return (
    <div
      className={cn(
        "pointer-events-none absolute inset-0 z-20 flex animate-fade-in items-center justify-center rounded-2xl",
        "border-2 border-dashed border-brand/70 bg-brand/10 backdrop-blur-[2px]",
      )}
      aria-hidden
    >
      <div className="animate-pop-in rounded-xl bg-bg-panel/95 px-4 py-3 text-center shadow-theme">
        <p className="text-sm font-medium text-content">
          {t("composer.dropFiles", { defaultValue: "Drop files to attach" })}
        </p>
        <p className="mt-0.5 text-[11px] text-content-faint">{targetLabel}</p>
      </div>
    </div>
  );
}
