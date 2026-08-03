import { useCallback, useEffect, useId, useRef, useState } from "react";
import Cropper, { type Area, type MediaSize } from "react-easy-crop";
import { useTranslation } from "react-i18next";
import "react-easy-crop/react-easy-crop.css";
import {
  applyZoomDelta,
  type ImageEditorPreset,
  type ImagePreviewShape,
  isIdentityTransform,
  zoomToPercent,
} from "@orrbit/shared";
import { cn } from "../../lib/cn.js";
import { processCroppedImage, revokeImageSource } from "../../lib/image-editor/process-image.js";
import { Avatar } from "../ui/Avatar.js";
import { Button } from "../ui/Button.js";
import { Icon } from "../ui/Icons.js";
import { Spinner } from "../ui/Spinner.js";

interface ImageEditorModalProps {
  open: boolean;
  imageSrc: string | null;
  preset: ImageEditorPreset;
  previewLabel: string;
  onClose: () => void;
  onConfirm: (file: File) => Promise<void>;
}

const INITIAL_CROP = { x: 0, y: 0 };
const INITIAL_ROTATION = 0;
const ZOOM_STEP = 0.05;
const PREVIEW_DEBOUNCE_MS = 120;

function previewShapeClass(shape: ImagePreviewShape): string {
  switch (shape) {
    case "circle":
      return "rounded-full";
    case "rounded-square":
      return "rounded-xl";
    default:
      return "rounded-md";
  }
}

export function ImageEditorModal({
  open,
  imageSrc,
  preset,
  previewLabel,
  onClose,
  onConfirm,
}: ImageEditorModalProps) {
  const { t } = useTranslation();
  const dialogTitleId = useId();
  const dialogDescriptionId = useId();
  const zoomLabelId = useId();

  const [crop, setCrop] = useState(INITIAL_CROP);
  const [zoom, setZoom] = useState(preset.minZoom);
  const [rotation, setRotation] = useState(INITIAL_ROTATION);
  const [croppedAreaPixels, setCroppedAreaPixels] = useState<Area | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewUpdating, setPreviewUpdating] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mediaReady, setMediaReady] = useState(false);

  const previewObjectUrlRef = useRef<string | null>(null);
  const croppedAreaPixelsRef = useRef<Area | null>(null);
  const previewTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const previewGenerationRef = useRef(0);
  const interactingRef = useRef(false);
  const mediaSizeRef = useRef<MediaSize | null>(null);
  const rotationRef = useRef(rotation);
  rotationRef.current = rotation;

  const clearPreviewTimer = useCallback(() => {
    if (previewTimerRef.current) {
      clearTimeout(previewTimerRef.current);
      previewTimerRef.current = null;
    }
  }, []);

  const revokePreview = useCallback(() => {
    if (previewObjectUrlRef.current) {
      revokeImageSource(previewObjectUrlRef.current);
      previewObjectUrlRef.current = null;
    }
    setPreviewUrl(null);
  }, []);

  const applyBaseline = useCallback(
    (nextRotation = INITIAL_ROTATION) => {
      setCrop(INITIAL_CROP);
      setZoom(preset.minZoom);
      setRotation(nextRotation);
    },
    [preset.minZoom],
  );

  const resetEditor = useCallback(() => {
    clearPreviewTimer();
    previewGenerationRef.current += 1;
    applyBaseline(INITIAL_ROTATION);
    croppedAreaPixelsRef.current = null;
    setCroppedAreaPixels(null);
    setError(null);
    setMediaReady(false);
    mediaSizeRef.current = null;
    revokePreview();
  }, [applyBaseline, clearPreviewTimer, revokePreview]);

  useEffect(() => {
    if (!open) {
      resetEditor();
    }
  }, [open, resetEditor]);

  useEffect(
    () => () => {
      clearPreviewTimer();
      previewGenerationRef.current += 1;
      revokePreview();
    },
    [clearPreviewTimer, revokePreview],
  );

  const schedulePreview = useCallback(
    (area: Area, nextRotation: number) => {
      clearPreviewTimer();
      if (!imageSrc) return;
      const generation = ++previewGenerationRef.current;
      previewTimerRef.current = setTimeout(() => {
        setPreviewUpdating(true);
        void processCroppedImage(imageSrc, area, preset, nextRotation)
          .then((file) => {
            if (generation !== previewGenerationRef.current) return;
            if (previewObjectUrlRef.current) revokeImageSource(previewObjectUrlRef.current);
            const nextPreview = URL.createObjectURL(file);
            previewObjectUrlRef.current = nextPreview;
            setPreviewUrl(nextPreview);
            setError(null);
          })
          .catch(() => {
            if (generation === previewGenerationRef.current) {
              setError(t("imageEditor.errors.processingFailed"));
            }
          })
          .finally(() => {
            if (generation === previewGenerationRef.current) {
              setPreviewUpdating(false);
            }
          });
      }, PREVIEW_DEBOUNCE_MS);
    },
    [clearPreviewTimer, imageSrc, preset, t],
  );

  const handleCropComplete = useCallback(
    (_: Area, areaPixels: Area) => {
      croppedAreaPixelsRef.current = areaPixels;
      setCroppedAreaPixels(areaPixels);
      if (!interactingRef.current) {
        schedulePreview(areaPixels, rotationRef.current);
      }
    },
    [schedulePreview],
  );

  const handleCropAreaChange = useCallback(
    (_: Area, areaPixels: Area) => {
      croppedAreaPixelsRef.current = areaPixels;
      setCroppedAreaPixels(areaPixels);
      // Programmatic Fit/Fill/Reset may only emit area changes (not interaction end).
      if (!interactingRef.current) {
        schedulePreview(areaPixels, rotationRef.current);
      }
    },
    [schedulePreview],
  );

  const handleInteractionStart = useCallback(() => {
    interactingRef.current = true;
    clearPreviewTimer();
  }, [clearPreviewTimer]);

  const handleInteractionEnd = useCallback(() => {
    interactingRef.current = false;
    const area = croppedAreaPixelsRef.current;
    if (area) schedulePreview(area, rotationRef.current);
  }, [schedulePreview]);

  const handleMediaLoaded = useCallback(
    (mediaSize: MediaSize) => {
      mediaSizeRef.current = mediaSize;
      // Cover @ minZoom + center: fills the crop without over-zooming on open.
      setCrop(INITIAL_CROP);
      setZoom(preset.minZoom);
      setRotation(INITIAL_ROTATION);
      setMediaReady(true);
    },
    [preset.minZoom],
  );

  const setZoomClamped = useCallback(
    (next: number) => {
      setZoom(Math.min(preset.maxZoom, Math.max(preset.minZoom, next)));
    },
    [preset.maxZoom, preset.minZoom],
  );

  const applyFit = useCallback(() => {
    // Widest view that still fills the crop (cover @ minZoom), centered.
    setCrop(INITIAL_CROP);
    setZoom(preset.minZoom);
  }, [preset.minZoom]);

  const applyFill = useCallback(() => {
    // Centered cover with a mild punch-in when the source aspect differs from the crop.
    const media = mediaSizeRef.current;
    let nextZoom = preset.minZoom;
    if (media && media.naturalWidth > 0 && media.naturalHeight > 0) {
      const mediaAspect = media.naturalWidth / media.naturalHeight;
      const mismatch = Math.max(mediaAspect / preset.aspectRatio, preset.aspectRatio / mediaAspect);
      nextZoom = Math.min(preset.maxZoom, preset.minZoom * Math.min(Math.max(mismatch, 1), 1.35));
    }
    setCrop(INITIAL_CROP);
    setZoom(nextZoom);
  }, [preset.aspectRatio, preset.maxZoom, preset.minZoom]);

  const applyReset = useCallback(() => {
    applyBaseline(INITIAL_ROTATION);
  }, [applyBaseline]);

  const zoomPercent = zoomToPercent(zoom, preset.minZoom);
  const maxZoomPercent = zoomToPercent(preset.maxZoom, preset.minZoom);
  const canReset = !isIdentityTransform(crop, zoom, rotation, preset.minZoom);
  const showRotation = preset.rotationEnabled;

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !uploading) {
        event.preventDefault();
        onClose();
      }
      if (event.key === "+" || event.key === "=") {
        event.preventDefault();
        setZoom((value) => Math.min(preset.maxZoom, value + ZOOM_STEP));
      }
      if (event.key === "-") {
        event.preventDefault();
        setZoom((value) => Math.max(preset.minZoom, value - ZOOM_STEP));
      }
      if (showRotation && (event.key === "r" || event.key === "R")) {
        event.preventDefault();
        setRotation((value) => (value + 90) % 360);
      }
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        setCrop((value) => ({ ...value, x: value.x - 8 }));
      }
      if (event.key === "ArrowRight") {
        event.preventDefault();
        setCrop((value) => ({ ...value, x: value.x + 8 }));
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        setCrop((value) => ({ ...value, y: value.y - 8 }));
      }
      if (event.key === "ArrowDown") {
        event.preventDefault();
        setCrop((value) => ({ ...value, y: value.y + 8 }));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose, preset.maxZoom, preset.minZoom, showRotation, uploading]);

  if (!open || !imageSrc) return null;

  const handleSave = async () => {
    const area = croppedAreaPixelsRef.current ?? croppedAreaPixels;
    if (!area || uploading) return;
    setUploading(true);
    setError(null);
    try {
      const file = await processCroppedImage(imageSrc, area, preset, rotation);
      await onConfirm(file);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("imageEditor.errors.uploadFailed"));
    } finally {
      setUploading(false);
    }
  };

  const cropShape = preset.cropShape === "circle" ? "round" : "rect";

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-overlay/70 p-3 sm:p-4"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !uploading) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={dialogTitleId}
        aria-describedby={dialogDescriptionId}
        className="flex max-h-[95vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-border bg-bg-panel shadow-2xl"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="border-b border-border px-5 py-3.5">
          <h2 id={dialogTitleId} className="text-base font-semibold text-content">
            {t("imageEditor.title")}
          </h2>
          <p id={dialogDescriptionId} className="mt-1 text-sm text-content-muted">
            {t("imageEditor.description")}
          </p>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 py-4">
          <div className="flex min-h-0 flex-1 flex-col gap-3 lg:flex-row lg:items-stretch">
            <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
              <div
                className={cn(
                  "relative mx-auto w-full overflow-hidden rounded-lg bg-bg",
                  preset.aspectRatio === 1
                    ? "aspect-square max-h-[min(62vh,36rem)]"
                    : "max-h-[min(52vh,28rem)]",
                )}
                style={
                  preset.aspectRatio !== 1 ? { aspectRatio: String(preset.aspectRatio) } : undefined
                }
              >
                <Cropper
                  key={imageSrc}
                  image={imageSrc}
                  crop={crop}
                  zoom={zoom}
                  rotation={rotation}
                  aspect={preset.aspectRatio}
                  cropShape={cropShape}
                  showGrid={false}
                  objectFit="cover"
                  restrictPosition
                  zoomWithScroll
                  zoomSpeed={0.85}
                  roundCropAreaPixels
                  minZoom={preset.minZoom}
                  maxZoom={preset.maxZoom}
                  keyboardStep={6}
                  onCropChange={setCrop}
                  onZoomChange={setZoomClamped}
                  onRotationChange={setRotation}
                  onCropComplete={handleCropComplete}
                  onCropAreaChange={handleCropAreaChange}
                  onInteractionStart={handleInteractionStart}
                  onInteractionEnd={handleInteractionEnd}
                  onMediaLoaded={handleMediaLoaded}
                  cropperProps={{
                    onDoubleClick: (event) => {
                      event.preventDefault();
                      applyFit();
                    },
                  }}
                  classes={{
                    containerClassName: "cursor-grab active:cursor-grabbing",
                    cropAreaClassName:
                      "shadow-[0_0_0_9999px_rgba(0,0,0,0.62)] border-2 border-white/70",
                  }}
                  style={{
                    containerStyle: { backgroundColor: "transparent" },
                  }}
                />
              </div>

              <div className="flex flex-col gap-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-content-muted hover:bg-bg-hover hover:text-content disabled:opacity-40"
                    aria-label={t("imageEditor.zoomOut")}
                    disabled={uploading || zoom <= preset.minZoom}
                    onClick={() =>
                      setZoomClamped(
                        applyZoomDelta(zoom, -ZOOM_STEP, preset.minZoom, preset.maxZoom),
                      )
                    }
                  >
                    <Icon name="zoomOut" size={16} />
                  </button>

                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <input
                      id={zoomLabelId}
                      type="range"
                      className="h-1.5 w-full cursor-pointer accent-brand"
                      min={preset.minZoom}
                      max={preset.maxZoom}
                      step={0.01}
                      value={zoom}
                      disabled={uploading}
                      onChange={(event) => setZoomClamped(Number(event.target.value))}
                      aria-valuemin={preset.minZoom}
                      aria-valuemax={preset.maxZoom}
                      aria-valuenow={zoom}
                      aria-valuetext={`${zoomPercent}%`}
                      aria-label={t("imageEditor.zoom")}
                    />
                    <span className="w-12 shrink-0 text-right text-xs font-medium tabular-nums text-content">
                      {zoomPercent}%
                    </span>
                  </div>

                  <button
                    type="button"
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-content-muted hover:bg-bg-hover hover:text-content disabled:opacity-40"
                    aria-label={t("imageEditor.zoomIn")}
                    disabled={uploading || zoom >= preset.maxZoom}
                    onClick={() =>
                      setZoomClamped(
                        applyZoomDelta(zoom, ZOOM_STEP, preset.minZoom, preset.maxZoom),
                      )
                    }
                  >
                    <Icon name="zoomIn" size={16} />
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="subtle"
                    disabled={uploading}
                    onClick={applyFit}
                    aria-label={t("imageEditor.fit")}
                    title={t("imageEditor.fit")}
                  >
                    <Icon name="fit" size={14} />
                    {t("imageEditor.fit")}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="subtle"
                    disabled={uploading}
                    onClick={applyFill}
                    aria-label={t("imageEditor.fill")}
                    title={t("imageEditor.fill")}
                  >
                    <Icon name="fill" size={14} />
                    {t("imageEditor.fill")}
                  </Button>
                  {showRotation && (
                    <Button
                      type="button"
                      size="sm"
                      variant="subtle"
                      disabled={uploading}
                      onClick={() => setRotation((value) => (value + 90) % 360)}
                      aria-label={t("imageEditor.rotateRight")}
                      title={t("imageEditor.rotateRight")}
                    >
                      <Icon name="rotate" size={14} />
                      {t("imageEditor.rotateRight")}
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={uploading || !canReset}
                    onClick={applyReset}
                    aria-label={t("imageEditor.reset")}
                    title={t("imageEditor.reset")}
                  >
                    <Icon name="reset" size={14} />
                    {t("imageEditor.reset")}
                  </Button>
                  <span className="ml-auto hidden text-[11px] text-content-muted sm:inline">
                    {t("imageEditor.zoomHint", { max: maxZoomPercent })}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex w-full shrink-0 flex-row items-center gap-3 border-t border-border pt-3 lg:w-40 lg:flex-col lg:items-center lg:border-l lg:border-t-0 lg:pl-4 lg:pt-0">
              <p className="text-xs font-medium uppercase tracking-wide text-content-muted">
                {t("imageEditor.preview")}
              </p>
              <div
                className={cn(
                  "relative overflow-hidden border border-border bg-bg",
                  previewShapeClass(preset.previewShape),
                  preset.aspectRatio === 1 ? "h-20 w-20" : "h-16 w-full max-w-[9rem]",
                )}
              >
                {previewUrl ? (
                  <img src={previewUrl} alt="" className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-xs text-content-muted">
                    {previewUpdating || !mediaReady ? (
                      <Spinner className="h-4 w-4" />
                    ) : (
                      t("imageEditor.previewPending")
                    )}
                  </div>
                )}
                {previewUpdating && previewUrl && (
                  <div className="absolute inset-0 flex items-center justify-center bg-overlay/25">
                    <Spinner className="h-4 w-4" />
                  </div>
                )}
              </div>
              {preset.previewShape === "circle" && (
                <Avatar name={previewLabel} avatarUrl={previewUrl} size={40} />
              )}
            </div>
          </div>

          {error && (
            <p className="text-sm text-danger" role="alert">
              {error}
            </p>
          )}
          {uploading && (
            <p className="text-xs text-content-muted" role="status">
              {t("imageEditor.uploading")}
            </p>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t border-border px-5 py-3.5">
          <Button type="button" variant="ghost" disabled={uploading} onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            loading={uploading}
            disabled={uploading || !croppedAreaPixels}
            onClick={() => void handleSave()}
          >
            {t("imageEditor.saveImage")}
          </Button>
        </div>
      </div>
    </div>
  );
}
