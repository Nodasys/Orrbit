import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import Cropper, { type Area } from "react-easy-crop";
import "react-easy-crop/react-easy-crop.css";
import type { ImageEditorPreset, ImagePreviewShape } from "@orrbit/shared";
import { cn } from "../../lib/cn.js";
import { Button } from "../ui/Button.js";
import { Spinner } from "../ui/Spinner.js";
import { Avatar } from "../ui/Avatar.js";
import { processCroppedImage, revokeImageSource } from "../../lib/image-editor/process-image.js";

interface ImageEditorModalProps {
  open: boolean;
  imageSrc: string | null;
  preset: ImageEditorPreset;
  previewLabel: string;
  onClose: () => void;
  onConfirm: (file: File) => Promise<void>;
}

const INITIAL_ZOOM = 1;
const INITIAL_ROTATION = 0;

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
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(INITIAL_ZOOM);
  const [rotation, setRotation] = useState(INITIAL_ROTATION);
  const [croppedAreaPixels, setCroppedAreaPixels] = useState<Area | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const previewObjectUrlRef = useRef<string | null>(null);

  const resetEditor = useCallback(() => {
    setCrop({ x: 0, y: 0 });
    setZoom(INITIAL_ZOOM);
    setRotation(INITIAL_ROTATION);
    setCroppedAreaPixels(null);
    setError(null);
    if (previewObjectUrlRef.current) {
      revokeImageSource(previewObjectUrlRef.current);
      previewObjectUrlRef.current = null;
    }
    setPreviewUrl(null);
  }, []);

  useEffect(() => {
    if (!open) {
      resetEditor();
    }
  }, [open, resetEditor]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !uploading && !processing) {
        event.preventDefault();
        onClose();
      }
      if (event.key === "+" || event.key === "=") {
        event.preventDefault();
        setZoom((value) => Math.min(preset.maxZoom, value + 0.1));
      }
      if (event.key === "-") {
        event.preventDefault();
        setZoom((value) => Math.max(preset.minZoom, value - 0.1));
      }
      if (preset.rotationEnabled && (event.key === "r" || event.key === "R")) {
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
  }, [open, onClose, preset.maxZoom, preset.minZoom, preset.rotationEnabled, processing, uploading]);

  useEffect(() => {
    if (!open || !imageSrc || !croppedAreaPixels) return;
    let cancelled = false;
    setProcessing(true);
    void processCroppedImage(imageSrc, croppedAreaPixels, preset, rotation)
      .then(async (file) => {
        if (cancelled) return;
        if (previewObjectUrlRef.current) revokeImageSource(previewObjectUrlRef.current);
        const nextPreview = URL.createObjectURL(file);
        previewObjectUrlRef.current = nextPreview;
        setPreviewUrl(nextPreview);
      })
      .catch(() => {
        if (!cancelled) setError(t("imageEditor.errors.processingFailed"));
      })
      .finally(() => {
        if (!cancelled) setProcessing(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, imageSrc, croppedAreaPixels, preset, rotation, t]);

  useEffect(
    () => () => {
      if (previewObjectUrlRef.current) revokeImageSource(previewObjectUrlRef.current);
    },
    [],
  );

  if (!open || !imageSrc) return null;

  const busy = processing || uploading;

  const handleSave = async () => {
    if (!croppedAreaPixels || busy) return;
    setUploading(true);
    setError(null);
    try {
      const file = await processCroppedImage(imageSrc, croppedAreaPixels, preset, rotation);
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
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 p-3 sm:p-4"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={dialogTitleId}
        aria-describedby={dialogDescriptionId}
        className="flex max-h-[95vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-border bg-bg-panel shadow-2xl"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="border-b border-border px-5 py-4">
          <h2 id={dialogTitleId} className="text-base font-semibold text-content">
            {t("imageEditor.title")}
          </h2>
          <p id={dialogDescriptionId} className="mt-1 text-sm text-content-muted">
            {t("imageEditor.description")}
          </p>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-4 lg:flex-row">
          <div className="relative min-h-[280px] flex-1 overflow-hidden rounded-lg bg-bg">
            <Cropper
              image={imageSrc}
              crop={crop}
              zoom={zoom}
              rotation={rotation}
              aspect={preset.aspectRatio}
              cropShape={cropShape}
              showGrid={false}
              minZoom={preset.minZoom}
              maxZoom={preset.maxZoom}
              onCropChange={setCrop}
              onZoomChange={setZoom}
              onRotationChange={setRotation}
              onCropComplete={(_, areaPixels) => setCroppedAreaPixels(areaPixels)}
            />
          </div>

          <div className="flex w-full shrink-0 flex-col items-center gap-3 lg:w-44">
            <p className="text-xs font-medium uppercase tracking-wide text-content-muted">
              {t("imageEditor.preview")}
            </p>
            <div
              className={cn(
                "relative overflow-hidden border border-border bg-bg",
                previewShapeClass(preset.previewShape),
                preset.aspectRatio === 1 ? "h-24 w-24" : "h-20 w-full max-w-[10rem]",
              )}
            >
              {previewUrl ? (
                <img src={previewUrl} alt="" className="h-full w-full object-cover" />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-xs text-content-muted">
                  {processing ? <Spinner className="h-4 w-4" /> : t("imageEditor.previewPending")}
                </div>
              )}
            </div>
            {preset.previewShape === "circle" && (
              <Avatar name={previewLabel} avatarUrl={previewUrl} size={48} />
            )}
          </div>
        </div>

        <div className="space-y-4 border-t border-border px-5 py-4">
          <label className="flex flex-col gap-2">
            <span className="text-xs font-medium text-content-muted">{t("imageEditor.zoom")}</span>
            <input
              type="range"
              min={preset.minZoom}
              max={preset.maxZoom}
              step={0.01}
              value={zoom}
              disabled={busy}
              onChange={(event) => setZoom(Number(event.target.value))}
              aria-valuemin={preset.minZoom}
              aria-valuemax={preset.maxZoom}
              aria-valuenow={zoom}
            />
          </label>

          <div className="flex flex-wrap gap-2">
            {preset.rotationEnabled && (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="subtle"
                  disabled={busy}
                  onClick={() => setRotation((value) => (value - 90 + 360) % 360)}
                >
                  {t("imageEditor.rotateLeft")}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="subtle"
                  disabled={busy}
                  onClick={() => setRotation((value) => (value + 90) % 360)}
                >
                  {t("imageEditor.rotateRight")}
                </Button>
              </>
            )}
            <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={resetEditor}>
              {t("imageEditor.reset")}
            </Button>
          </div>

          {error && (
            <p className="text-sm text-danger" role="alert">
              {error}
            </p>
          )}
          {busy && (
            <p className="text-xs text-content-muted" role="status">
              {uploading ? t("imageEditor.uploading") : t("imageEditor.processing")}
            </p>
          )}

          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" disabled={uploading} onClick={onClose}>
              {t("common.cancel")}
            </Button>
            <Button type="button" loading={uploading} disabled={busy || !croppedAreaPixels} onClick={() => void handleSave()}>
              {t("imageEditor.saveImage")}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
