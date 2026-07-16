import { useTranslation } from "react-i18next";
import { cn } from "../../lib/cn.js";

export function DropOverlay({
  active,
  targetLabel,
}: {
  active: boolean;
  targetLabel: string;
}) {
  const { t } = useTranslation();
  if (!active) return null;

  return (
    <div
      className={cn(
        "pointer-events-none absolute inset-0 z-20 flex items-center justify-center rounded-lg",
        "border-2 border-dashed border-brand bg-brand/10 backdrop-blur-[1px]",
      )}
      aria-hidden
    >
      <div className="rounded-md bg-bg-panel/95 px-4 py-3 text-center shadow-sm">
        <p className="text-sm font-medium text-content">
          {t("composer.dropFiles", { defaultValue: "Drop files to attach" })}
        </p>
        <p className="mt-0.5 text-[11px] text-content-faint">{targetLabel}</p>
      </div>
    </div>
  );
}
