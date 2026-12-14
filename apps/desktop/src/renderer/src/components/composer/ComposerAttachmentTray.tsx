import { useTranslation } from "react-i18next";
import type { PendingAttachment } from "../../hooks/useComposerAttachments.js";
import { cn } from "../../lib/cn.js";
import { Icon } from "../ui/Icons.js";

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** What the tray needs from an upload; channel and DM composers track slightly different data. */
export type TrayAttachment = Pick<
  PendingAttachment,
  "localId" | "file" | "progress" | "error" | "previewUrl" | "spoiler" | "sendAsDocument"
> & {
  status: PendingAttachment["status"] | "queued";
  /** Undefined when the target does not support captions. */
  caption?: string;
  isVoiceMessage?: boolean;
};

/** Pending uploads shown as a row of tiles inside the composer card. */
export function ComposerAttachmentTray({
  pending,
  onRemove,
  onRetry,
  onReorder,
  onUpdate,
  spoilersEnabled,
  originalEnabled,
}: {
  pending: TrayAttachment[];
  onRemove: (localId: string) => void;
  onRetry?: (localId: string) => void;
  onReorder?: (from: number, to: number) => void;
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
      className="flex gap-2 overflow-x-auto border-b border-border-subtle px-3 pb-3 pt-3"
      role="list"
      aria-label={t("composer.attachments", { defaultValue: "Attachments" })}
    >
      {pending.map((item, index) => {
        const extension = item.isVoiceMessage
          ? "VOX"
          : (item.file.name.split(".").pop()?.slice(0, 4).toUpperCase() ?? "");
        const status =
          item.status === "uploading"
            ? `${Math.round(item.progress * 100)}%`
            : item.status === "processing"
              ? t("composer.processing", { defaultValue: "Processing" })
              : item.status === "failed"
                ? (item.error ?? t("common.error"))
                : formatBytes(item.file.size);
        return (
          <div
            key={item.localId}
            role="listitem"
            className={cn(
              "group relative flex w-44 shrink-0 animate-pop-in flex-col overflow-hidden rounded-xl border bg-bg-panel",
              item.status === "failed" ? "border-danger/60" : "border-border",
            )}
          >
            <div className="relative h-24 bg-bg-hover">
              {item.previewUrl ? (
                <img
                  src={item.previewUrl}
                  alt=""
                  className={cn(
                    "h-full w-full object-cover transition-[filter] duration-200",
                    item.spoiler && "blur-md",
                  )}
                />
              ) : (
                <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-content-faint">
                  <Icon name={item.isVoiceMessage ? "mic" : "paperclip"} size={20} />
                  <span className="text-[10px] font-semibold tracking-wide">{extension}</span>
                </div>
              )}
              {item.status === "uploading" && (
                <div className="absolute inset-x-0 bottom-0 h-1 bg-black/30">
                  <div
                    className="h-full bg-brand transition-[width] duration-300"
                    style={{ width: `${Math.round(item.progress * 100)}%` }}
                  />
                </div>
              )}
              <div className="absolute right-1.5 top-1.5 flex gap-1 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
                {onReorder && index > 0 && (
                  <TileButton
                    label={t("composer.moveUp", { defaultValue: "Move up" })}
                    onClick={() => onReorder(index, index - 1)}
                  >
                    <Icon name="chevron" size={12} className="rotate-180" />
                  </TileButton>
                )}
                {onReorder && index < pending.length - 1 && (
                  <TileButton
                    label={t("composer.moveDown", { defaultValue: "Move down" })}
                    onClick={() => onReorder(index, index + 1)}
                  >
                    <Icon name="chevron" size={12} />
                  </TileButton>
                )}
                {onRetry && item.status === "failed" && (
                  <TileButton
                    label={t("composer.retry", { defaultValue: "Retry" })}
                    onClick={() => onRetry(item.localId)}
                  >
                    <Icon name="reset" size={12} />
                  </TileButton>
                )}
                <TileButton
                  label={t("composer.remove", { defaultValue: "Remove" })}
                  onClick={() => onRemove(item.localId)}
                  danger
                >
                  <Icon name="close" size={12} />
                </TileButton>
              </div>
            </div>
            <div className="min-w-0 space-y-1.5 p-2">
              <div>
                <p className="truncate text-[12px] font-medium text-content" title={item.file.name}>
                  {item.file.name}
                </p>
                <p
                  className={cn(
                    "truncate text-[11px]",
                    item.status === "failed" ? "text-danger" : "text-content-faint",
                  )}
                >
                  {status}
                </p>
              </div>
              {item.previewUrl && item.caption !== undefined && (
                <input
                  type="text"
                  value={item.caption}
                  onChange={(event) => onUpdate(item.localId, { caption: event.target.value })}
                  placeholder={t("composer.caption", { defaultValue: "Caption" })}
                  className="w-full rounded-md border border-border-subtle bg-bg-raised px-2 py-1 text-[11px] text-content outline-none transition-colors placeholder:text-content-faint focus:border-brand/50"
                  maxLength={500}
                />
              )}
              {(spoilersEnabled || (originalEnabled && !item.isVoiceMessage)) && (
                <div className="flex flex-wrap gap-1">
                  {spoilersEnabled && (
                    <ToggleChip
                      active={item.spoiler}
                      onClick={() => onUpdate(item.localId, { spoiler: !item.spoiler })}
                    >
                      {t("composer.spoiler", { defaultValue: "Spoiler" })}
                    </ToggleChip>
                  )}
                  {originalEnabled && !item.isVoiceMessage && (
                    <ToggleChip
                      active={item.sendAsDocument}
                      onClick={() =>
                        onUpdate(item.localId, { sendAsDocument: !item.sendAsDocument })
                      }
                    >
                      {t("composer.sendAsOriginal", { defaultValue: "Original file" })}
                    </ToggleChip>
                  )}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function TileButton({
  label,
  onClick,
  danger,
  children,
}: {
  label: string;
  onClick: () => void;
  danger?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={cn(
        "flex h-6 w-6 items-center justify-center rounded-md bg-black/55 text-white backdrop-blur-sm transition-colors",
        danger ? "hover:bg-danger" : "hover:bg-black/75",
      )}
    >
      {children}
    </button>
  );
}

function ToggleChip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "rounded-full border px-2 py-0.5 text-[10.5px] font-medium transition-colors",
        active
          ? "border-brand/40 bg-brand/15 text-brand"
          : "border-border-subtle text-content-faint hover:border-border hover:text-content-muted",
      )}
    >
      {children}
    </button>
  );
}
