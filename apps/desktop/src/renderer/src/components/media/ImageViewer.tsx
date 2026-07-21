import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { MediaAttachmentDTO } from "@orrbit/shared";
import { useAuthenticatedMediaUrl } from "./useAuthenticatedMediaUrl.js";
import {
  clampPan,
  clampZoomScale,
  computeFitScale,
  zoomPercent,
} from "./image-viewer-math.js";
import { downloadMediaAttachment } from "./download-media.js";
import { buildMediaAttachmentMenu } from "./media-context-menu.js";
import { pauseActiveMediaPlayback } from "./media-playback.js";
import { openContextMenu } from "../context-menu/ContextMenu.js";
import { useToastStore } from "../../store/toast.js";
import { Icon } from "../ui/Icons.js";
import { cn } from "../../lib/cn.js";

function viewerVariant(attachment: MediaAttachmentDTO) {
  if (attachment.urls.fullscreen) return "fullscreen" as const;
  if (attachment.urls.preview) return "preview" as const;
  if (attachment.urls.original) return "original" as const;
  return "primary" as const;
}

export function ImageViewer({
  attachments,
  index,
  onClose,
  onIndexChange,
}: {
  attachments: MediaAttachmentDTO[];
  index: number;
  onClose: () => void;
  onIndexChange: (index: number) => void;
}) {
  const { t } = useTranslation();
  const pushToast = useToastStore((s) => s.push);
  const attachment = attachments[index];
  const variant = attachment ? viewerVariant(attachment) : "primary";
  const canLoad = Boolean(
    attachment &&
      (attachment.urls.primary ||
        attachment.urls.original ||
        attachment.urls.preview ||
        attachment.urls.fullscreen),
  );
  const { url, loading, error } = useAuthenticatedMediaUrl(
    attachment?.id,
    variant,
    canLoad,
  );

  const viewportRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const [natural, setNatural] = useState({ w: 0, h: 0 });
  const [viewport, setViewport] = useState({ w: 0, h: 0 });
  const [fitScale, setFitScale] = useState(1);
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const dragging = useRef(false);
  const didDrag = useRef(false);
  const lastPointer = useRef({ x: 0, y: 0 });
  const pinchStart = useRef<{ distance: number; scale: number } | null>(null);

  const recalculateFit = useCallback(() => {
    const el = viewportRef.current;
    if (!el || natural.w <= 0 || natural.h <= 0) return;
    const nextFit = computeFitScale(natural.w, natural.h, el.clientWidth, el.clientHeight);
    setViewport({ w: el.clientWidth, h: el.clientHeight });
    setFitScale(nextFit);
    setScale(nextFit);
    setOffset({ x: 0, y: 0 });
  }, [natural.h, natural.w]);

  useEffect(() => {
    pauseActiveMediaPlayback();
  }, []);

  useEffect(() => {
    setNatural({ w: 0, h: 0 });
    setScale(1);
    setOffset({ x: 0, y: 0 });
  }, [index, attachment?.id]);

  useEffect(() => {
    recalculateFit();
  }, [recalculateFit]);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => {
      if (natural.w <= 0 || natural.h <= 0) return;
      const nextFit = computeFitScale(natural.w, natural.h, el.clientWidth, el.clientHeight);
      setViewport({ w: el.clientWidth, h: el.clientHeight });
      setFitScale(nextFit);
      // Viewport changed (e.g. docked DevTools) — return to fit so framing stays correct.
      setScale(nextFit);
      setOffset({ x: 0, y: 0 });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [natural.h, natural.w]);

  const applyScale = useCallback(
    (next: number, originX?: number, originY?: number) => {
      const clamped = clampZoomScale(next, fitScale);
      setScale(clamped);
      setOffset((current) => {
        if (originX == null || originY == null || !viewportRef.current) {
          return clampPan(
            current,
            clamped,
            fitScale,
            natural.w,
            natural.h,
            viewport.w,
            viewport.h,
          );
        }
        const rect = viewportRef.current.getBoundingClientRect();
        const cx = originX - rect.left - rect.width / 2;
        const cy = originY - rect.top - rect.height / 2;
        const ratio = clamped / scale;
        const moved = {
          x: cx - (cx - current.x) * ratio,
          y: cy - (cy - current.y) * ratio,
        };
        return clampPan(moved, clamped, fitScale, natural.w, natural.h, viewport.w, viewport.h);
      });
    },
    [fitScale, natural.h, natural.w, scale, viewport.h, viewport.w],
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        onIndexChange(Math.min(attachments.length - 1, index + 1));
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        onIndexChange(Math.max(0, index - 1));
      } else if (event.key === "+" || event.key === "=") {
        event.preventDefault();
        applyScale(scale * 1.15);
      } else if (event.key === "-" || event.key === "_") {
        event.preventDefault();
        applyScale(scale / 1.15);
      } else if (event.key === "0") {
        event.preventDefault();
        setScale(fitScale);
        setOffset({ x: 0, y: 0 });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [applyScale, attachments.length, fitScale, index, onClose, onIndexChange, scale]);

  const onDownload = async (kind: "optimized" | "original") => {
    if (!attachment) return;
    try {
      await downloadMediaAttachment(attachment, kind);
    } catch {
      pushToast(t("media.downloadFailed"), "error");
    }
  };

  const onImageContextMenu = (event: React.MouseEvent) => {
    if (!attachment) return;
    openContextMenu(
      event,
      buildMediaAttachmentMenu({
        attachment,
        t,
        onCopied: () => pushToast(t("media.copied"), "success"),
        onCopyFailed: () => pushToast(t("media.copyFailed"), "error"),
        onDownloadFailed: () => pushToast(t("media.downloadFailed"), "error"),
      }),
    );
  };

  if (!attachment) return null;

  const canPan = scale > fitScale + 0.001;
  const hasOriginal = Boolean(attachment.urls.original);
  const sizeBytes = attachment.optimizedSizeBytes ?? attachment.originalSizeBytes;
  const takenAt = new Date(attachment.createdAt);
  const metaBits = [
    formatBytes(sizeBytes),
    attachment.width && attachment.height
      ? `${attachment.width}×${attachment.height}`
      : null,
    attachment.fileExtension ? attachment.fileExtension.toUpperCase() : null,
    attachment.mimeType?.split("/")[1]?.toUpperCase() ?? null,
  ].filter(Boolean);

  return (
    <div
      className="image-viewer-overlay fixed inset-0 z-[80] flex flex-col bg-overlay/55 backdrop-blur-xl"
      role="dialog"
      aria-modal="true"
      aria-label={attachment.originalFilename}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="image-viewer-chrome flex items-start gap-3 px-4 py-3 text-white"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="min-w-0 flex-1 rounded-xl border border-white/10 bg-overlay/35 px-3 py-2 shadow-lg backdrop-blur-md">
          <p className="truncate text-sm font-medium tracking-tight">
            {attachment.originalFilename}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-white/70">
            <time dateTime={takenAt.toISOString()} className="tabular-nums">
              {formatPictureDate(takenAt, t)}
            </time>
            {metaBits.map((bit) => (
              <span key={bit} className="inline-flex items-center gap-2">
                <span className="text-white/30" aria-hidden>
                  ·
                </span>
                <span className="tabular-nums">{bit}</span>
              </span>
            ))}
            {attachments.length > 1 && (
              <span className="inline-flex items-center gap-2">
                <span className="text-white/30" aria-hidden>
                  ·
                </span>
                <span>
                  {t("media.counter", { current: index + 1, total: attachments.length })}
                </span>
              </span>
            )}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1 rounded-xl border border-white/10 bg-overlay/35 px-1.5 py-1 backdrop-blur-md">
          <ToolbarButton
            label={t("media.download")}
            onClick={() => void onDownload("optimized")}
          >
            <Icon name="download" size={18} />
          </ToolbarButton>
          {hasOriginal && (
            <button
              type="button"
              className="rounded-lg px-2 py-1.5 text-xs text-white/90 hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand"
              onClick={() => void onDownload("original")}
            >
              {t("media.downloadOriginal")}
            </button>
          )}
          <ToolbarButton label={t("media.zoomOut")} onClick={() => applyScale(scale / 1.2)}>
            <Icon name="zoomOut" size={18} />
          </ToolbarButton>
          <span className="min-w-[3.5rem] text-center text-xs text-white/80 tabular-nums">
            {t("media.zoomPercent", { percent: zoomPercent(scale, fitScale) })}
          </span>
          <ToolbarButton label={t("media.zoomIn")} onClick={() => applyScale(scale * 1.2)}>
            <Icon name="zoomIn" size={18} />
          </ToolbarButton>
          <ToolbarButton
            label={t("media.zoomFit")}
            onClick={() => {
              setScale(fitScale);
              setOffset({ x: 0, y: 0 });
            }}
          >
            <Icon name="fit" size={18} />
          </ToolbarButton>
          <ToolbarButton label={t("media.closeViewer")} onClick={onClose}>
            <Icon name="close" size={18} />
          </ToolbarButton>
        </div>
      </div>

      <div
        ref={viewportRef}
        className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) onClose();
        }}
        onWheel={(event) => {
          event.preventDefault();
          const factor = event.deltaY < 0 ? 1.1 : 1 / 1.1;
          applyScale(scale * factor, event.clientX, event.clientY);
        }}
        onPointerDown={(event) => {
          if ((event.target as HTMLElement).closest("[data-viewer-controls]")) return;
          if (!canPan && event.target !== imgRef.current) return;
          if (!canPan) return;
          dragging.current = true;
          didDrag.current = false;
          lastPointer.current = { x: event.clientX, y: event.clientY };
          (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
        }}
        onPointerMove={(event) => {
          if (!dragging.current) return;
          const dx = event.clientX - lastPointer.current.x;
          const dy = event.clientY - lastPointer.current.y;
          if (Math.abs(dx) + Math.abs(dy) > 2) didDrag.current = true;
          lastPointer.current = { x: event.clientX, y: event.clientY };
          setOffset((value) =>
            clampPan(
              { x: value.x + dx, y: value.y + dy },
              scale,
              fitScale,
              natural.w,
              natural.h,
              viewport.w,
              viewport.h,
            ),
          );
        }}
        onPointerUp={() => {
          dragging.current = false;
        }}
        onDoubleClick={(event) => {
          event.stopPropagation();
          if (scale > fitScale + 0.01) {
            setScale(fitScale);
            setOffset({ x: 0, y: 0 });
          } else {
            applyScale(fitScale * 2, event.clientX, event.clientY);
          }
        }}
        onTouchStart={(event) => {
          if (event.touches.length === 2) {
            const [a, b] = [event.touches[0]!, event.touches[1]!];
            const distance = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
            pinchStart.current = { distance, scale };
          }
        }}
        onTouchMove={(event) => {
          if (event.touches.length === 2 && pinchStart.current) {
            event.preventDefault();
            const [a, b] = [event.touches[0]!, event.touches[1]!];
            const distance = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
            applyScale(pinchStart.current.scale * (distance / pinchStart.current.distance));
          }
        }}
        onTouchEnd={() => {
          pinchStart.current = null;
        }}
      >
        {url ? (
          <div className="image-viewer-media flex items-center justify-center">
            <img
              ref={imgRef}
              src={url}
              alt={attachment.originalFilename}
              draggable={false}
              className={cn(
                "max-h-none max-w-none select-none",
                canPan ? "cursor-grab active:cursor-grabbing" : "cursor-default",
              )}
              style={{
                width: natural.w ? natural.w * scale : undefined,
                height: natural.h ? natural.h * scale : undefined,
                transform: `translate(${offset.x}px, ${offset.y}px)`,
                transition: dragging.current
                  ? "none"
                  : "transform 120ms cubic-bezier(0.22, 1, 0.36, 1)",
              }}
              onLoad={(event) => {
                const img = event.currentTarget;
                setNatural({ w: img.naturalWidth, h: img.naturalHeight });
              }}
              onClick={(event) => {
                event.stopPropagation();
                if (didDrag.current) {
                  didDrag.current = false;
                }
              }}
              onMouseDown={(event) => event.stopPropagation()}
              onContextMenu={onImageContextMenu}
            />
          </div>
        ) : (
          <p className="text-sm text-white/70">
            {error
              ? t("media.imageUnavailable")
              : loading
                ? t("media.imageLoading")
                : t("media.imageUnavailable")}
          </p>
        )}
      </div>

      {attachments.length > 1 && (
        <div
          className="flex items-center justify-center gap-3 pb-4 text-white"
          data-viewer-controls
          onMouseDown={(event) => event.stopPropagation()}
        >
          <button
            type="button"
            className="rounded px-3 py-1 text-sm hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand disabled:opacity-40"
            disabled={index <= 0}
            onClick={() => onIndexChange(index - 1)}
          >
            {t("media.previous")}
          </button>
          <button
            type="button"
            className="rounded px-3 py-1 text-sm hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand disabled:opacity-40"
            disabled={index >= attachments.length - 1}
            onClick={() => onIndexChange(index + 1)}
          >
            {t("media.next")}
          </button>
        </div>
      )}
    </div>
  );
}

function ToolbarButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      className="rounded-lg p-1.5 text-white hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand"
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatPictureDate(date: Date, t: (key: string, opts?: Record<string, unknown>) => string) {
  if (Number.isNaN(date.getTime())) {
    return t("media.unknownDate", { defaultValue: "Unknown date" });
  }
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  const time = date.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  if (sameDay) {
    return t("media.todayAt", { defaultValue: "Today · {{time}}", time });
  }
  const datePart = date.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
  return `${datePart} · ${time}`;
}
