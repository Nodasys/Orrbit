import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { DmQuotationDTO, MessageQuotationDTO } from "@orrbit/shared";
import { cn } from "../../lib/cn.js";

const COLLAPSE_AFTER = 2;

type Quotation = DmQuotationDTO | MessageQuotationDTO;

export function QuotationBlock({
  quotations,
  invert,
  onJump,
}: {
  quotations: Quotation[];
  invert?: boolean;
  onJump?: (quotedMessageId: string) => void;
}) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  if (quotations.length === 0) return null;

  const ordered = [...quotations].sort((a, b) => a.sortOrder - b.sortOrder);
  const visible = expanded ? ordered : ordered.slice(0, COLLAPSE_AFTER);
  const hidden = ordered.length - visible.length;

  return (
    <div className="mb-1 space-y-1">
      {visible.map((quote) => (
        <button
          key={`${quote.quotedMessageId}-${quote.sortOrder}`}
          type="button"
          disabled={quote.unavailable || !onJump}
          onClick={() => onJump?.(quote.quotedMessageId)}
          className={cn(
            "w-full rounded-md border-l-2 px-2 py-1 text-left",
            invert
              ? "border-white/50 bg-white/10"
              : "border-brand/60 bg-bg-raised/70",
            !quote.unavailable && onJump && "hover:opacity-90",
          )}
        >
          <p className={cn("text-[10px]", invert ? "text-white/70" : "text-content-faint")}>
            {quote.snapshotAuthorName}
          </p>
          <p className={cn("truncate text-[11px]", invert ? "text-white/90" : "text-content-muted")}>
            {quote.unavailable ? t("dm.messageUnavailable") : quote.snapshotExcerpt}
          </p>
        </button>
      ))}
      {hidden > 0 && (
        <button
          type="button"
          className={cn("text-[10px]", invert ? "text-white/70" : "text-content-faint")}
          onClick={() => setExpanded(true)}
        >
          {t("dm.showMoreQuotes", { count: hidden })}
        </button>
      )}
    </div>
  );
}
