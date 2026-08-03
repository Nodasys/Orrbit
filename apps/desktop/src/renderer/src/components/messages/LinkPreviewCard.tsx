import type { LinkPreviewDTO } from "@orrbit/shared";
import { useTranslation } from "react-i18next";
import { cn } from "../../lib/cn.js";
import { openExternalUrl } from "../../lib/openExternal.js";

interface LinkPreviewCardProps {
  preview: LinkPreviewDTO;
  className?: string;
  onHide?: () => void;
}

export function LinkPreviewCard({ preview, className, onHide }: LinkPreviewCardProps) {
  const { t } = useTranslation();

  if (preview.status !== "ready") return null;

  const title = preview.title ?? preview.domain ?? preview.url;
  let domain = preview.domain;
  if (!domain) {
    try {
      domain = new URL(preview.url).hostname;
    } catch {
      domain = preview.url;
    }
  }

  return (
    <div className={cn("mt-2 flex max-w-md flex-col gap-1", className)}>
      <button
        type="button"
        onClick={() => void openExternalUrl(preview.url)}
        className="flex w-full overflow-hidden rounded-md border border-border bg-bg-panel text-left transition-colors hover:bg-bg-hover"
        title={t("message.openLink")}
      >
        {preview.imageUrl && (
          <div className="h-20 w-28 shrink-0 overflow-hidden border-r border-border bg-bg-raised">
            <img
              src={preview.imageUrl}
              alt=""
              className="h-full max-h-20 w-full max-w-28 object-cover"
              loading="lazy"
              referrerPolicy="no-referrer"
            />
          </div>
        )}
        <div className="min-w-0 flex-1 p-3">
          <p className="truncate text-sm font-medium text-content">{title}</p>
          {preview.description && (
            <p className="mt-0.5 line-clamp-2 text-xs text-content-muted">{preview.description}</p>
          )}
          <p className="mt-1 truncate text-[11px] text-content-faint">{domain}</p>
        </div>
      </button>
      {onHide && (
        <button
          type="button"
          onClick={onHide}
          className="self-start text-[11px] text-content-faint hover:text-content"
        >
          {t("message.hidePreview")}
        </button>
      )}
    </div>
  );
}
