import { useTranslation } from "react-i18next";
import type { PendingAttachment } from "../../hooks/useComposerAttachments.js";
import { cn } from "../../lib/cn.js";
import { Icon } from "../ui/Icons.js";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function ComposerAttachmentTray({
  pending,
  onRemove,
  onRetry,
  onReorder,
  onUpdate,
  spoilersEnabled,
  originalEnabled,
}: {
  pending: PendingAttachment[];
  onRemove: (localId: string) => void;
  onRetry: (localId: string) => void;
  onReorder: (from: number, to: number) => void;
  onUpdate: (
    localId: string,
    patch: Partial<Pick<PendingAttachment, "spoiler" | "sendAsDocument" | "caption">>,
  ) => void;
  spoilersEnabled?: boolean;
  originalEnabled?: boolean;
}) {
  const { t } = useTranslation();
  if (pending.length === 0) return null;

  return (
    <div
      className="mb-2 space-y-1"
      role="list"
      aria-label={t("composer.attachments", { defaultValue: "Attachments" })}
    >
      {pending.map((item, index) => (
        <div
          key={item.localId}
          role="listitem"
          className="flex items-center gap-2 rounded-md border border-border bg-bg-panel px-2 py-1.5"
        >
          {item.previewUrl ? (
            <img
              src={item.previewUrl}
              alt=""
              className={cn("h-10 w-10 shrink-0 rounded object-cover", item.spoiler && "blur-md")}
            />
          ) : (
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded bg-bg-raised text-[10px] text-content-faint">
              {item.isVoiceMessage
                ? "VOX"
                : item.file.name.split(".").pop()?.slice(0, 4).toUpperCase()}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-[12px] text-content">{item.file.name}</p>
            <p className="text-[10px] text-content-faint">
              {formatBytes(item.file.size)}
              {item.status === "uploading"
                ? ` · ${Math.round(item.progress * 100)}%`
                : item.status === "processing"
                  ? ` · ${t("composer.processing", { defaultValue: "Processing" })}`
                  : item.status === "failed"
                    ? ` · ${item.error ?? "failed"}`
                    : item.status === "ready"
                      ? ` · ${t("composer.ready", { defaultValue: "Ready" })}`
                      : ""}
            </p>
            {item.status === "uploading" && (
              <div className="mt-1 h-1 overflow-hidden rounded bg-bg-raised">
                <div
                  className="h-full bg-brand"
                  style={{ width: `${Math.round(item.progress * 100)}%` }}
                />
              </div>
            )}
            {item.previewUrl && (
              <input
                type="text"
                value={item.caption}
                onChange={(e) => onUpdate(item.localId, { caption: e.target.value })}
                placeholder={t("composer.caption", { defaultValue: "Caption" })}
                className="mt-1 w-full rounded border border-border bg-bg-raised px-1.5 py-0.5 text-[11px] text-content"
                maxLength={500}
              />
            )}
            <div className="mt-1 flex flex-wrap gap-2">
              {spoilersEnabled && (
                <label className="flex items-center gap-1 text-[10px] text-content-muted">
                  <input
                    type="checkbox"
                    checked={item.spoiler}
                    onChange={(e) => onUpdate(item.localId, { spoiler: e.target.checked })}
                  />
                  {t("composer.spoiler", { defaultValue: "Spoiler" })}
                </label>
              )}
              {originalEnabled && !item.isVoiceMessage && (
                <label className="flex items-center gap-1 text-[10px] text-content-muted">
                  <input
                    type="checkbox"
                    checked={item.sendAsDocument}
                    onChange={(e) => onUpdate(item.localId, { sendAsDocument: e.target.checked })}
                  />
                  {t("composer.sendAsOriginal", { defaultValue: "Original file" })}
                </label>
              )}
            </div>
          </div>
          <div className="flex shrink-0 flex-col gap-0.5">
            {index > 0 && (
              <button
                type="button"
                className="rounded p-1 text-content-faint hover:bg-bg-hover"
                aria-label={t("composer.moveUp", { defaultValue: "Move up" })}
                onClick={() => onReorder(index, index - 1)}
              >
                <Icon name="chevron" size={12} className="-rotate-90" />
              </button>
            )}
            {index < pending.length - 1 && (
              <button
                type="button"
                className="rounded p-1 text-content-faint hover:bg-bg-hover"
                aria-label={t("composer.moveDown", { defaultValue: "Move down" })}
                onClick={() => onReorder(index, index + 1)}
              >
                <Icon name="chevron" size={12} className="rotate-90" />
              </button>
            )}
            {item.status === "failed" && (
              <button
                type="button"
                className="rounded p-1 text-brand hover:bg-bg-hover"
                aria-label={t("composer.retry", { defaultValue: "Retry" })}
                onClick={() => onRetry(item.localId)}
              >
                <Icon name="reset" size={12} />
              </button>
            )}
            <button
              type="button"
              className="rounded p-1 text-content-faint hover:bg-bg-hover hover:text-content"
              aria-label={t("composer.remove", { defaultValue: "Remove" })}
              onClick={() => onRemove(item.localId)}
            >
              <Icon name="close" size={12} />
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
