import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { ImageEditorPreset } from "@orrbit/shared";
import { IMAGE_ALLOWED_MIME_TYPES } from "@orrbit/shared";
import { ImageEditorModal } from "./ImageEditorModal.js";
import {
  prepareImageEditorSource,
  validationErrorMessage,
} from "../../lib/image-editor/open-image-editor.js";
import { revokeImageSource } from "../../lib/image-editor/process-image.js";
import { useToastStore } from "../../store/toast.js";
import { cn } from "../../lib/cn.js";

const ACCEPT = IMAGE_ALLOWED_MIME_TYPES.join(",");

export interface ImageUploadFieldProps {
  preset: ImageEditorPreset;
  previewLabel: string;
  currentImageUrl?: string | null;
  uploading?: boolean;
  error?: string | null;
  disabled?: boolean;
  onUpload: (file: File) => Promise<boolean>;
  onRemove?: () => Promise<boolean>;
  changeLabel: string;
  removeLabel?: string;
  hint?: string;
  preview?: ReactNode;
  className?: string;
}

export function ImageUploadField({
  preset,
  previewLabel,
  currentImageUrl = null,
  uploading = false,
  error = null,
  disabled = false,
  onUpload,
  onRemove,
  changeLabel,
  removeLabel,
  hint,
  preview,
  className,
}: ImageUploadFieldProps) {
  const { t } = useTranslation();
  const inputRef = useRef<HTMLInputElement>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorImageSrc, setEditorImageSrc] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [uploadInFlight, setUploadInFlight] = useState(false);
  const pushToast = useToastStore((state) => state.push);

  const displayError = localError ?? error;
  const busy = uploading || uploadInFlight;

  const closeEditor = () => {
    if (editorImageSrc) revokeImageSource(editorImageSrc);
    setEditorImageSrc(null);
    setEditorOpen(false);
    if (inputRef.current) inputRef.current.value = "";
  };

  const handleFileSelected = async (file: File | undefined) => {
    if (!file || busy || disabled) return;
    setLocalError(null);

    const prepared = await prepareImageEditorSource(file, preset);
    if (!prepared.ok) {
      setLocalError(validationErrorMessage(prepared.code, t, preset));
      if (inputRef.current) inputRef.current.value = "";
      return;
    }

    setEditorImageSrc(prepared.source.objectUrl);
    setEditorOpen(true);
  };

  const handleConfirm = async (processedFile: File) => {
    if (uploadInFlight) return;
    setUploadInFlight(true);
    try {
      const ok = await onUpload(processedFile);
      if (!ok) {
        throw new Error(t("imageEditor.errors.uploadFailed"));
      }
      pushToast(t("imageEditor.uploadSuccess"), "success");
    } finally {
      setUploadInFlight(false);
    }
  };

  const handleRemove = async () => {
    if (!onRemove || busy) return;
    setLocalError(null);
    const ok = await onRemove();
    if (ok) {
      pushToast(t("imageEditor.removeSuccess"), "success");
    }
  };

  return (
    <div className={cn("space-y-2", className)}>
      <div className="flex flex-wrap items-center gap-3">
        {preview}
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={inputRef}
            type="file"
            accept={ACCEPT}
            className="sr-only"
            disabled={busy || disabled}
            onChange={(event) => void handleFileSelected(event.target.files?.[0])}
          />
          <button
            type="button"
            className="inline-flex h-8 items-center rounded-md border border-border px-3 text-sm text-content hover:bg-bg-hover disabled:opacity-50"
            disabled={busy || disabled}
            onClick={() => inputRef.current?.click()}
          >
            {busy ? t("imageEditor.uploading") : changeLabel}
          </button>
          {currentImageUrl && onRemove && removeLabel && (
            <button
              type="button"
              className="inline-flex h-8 items-center rounded-md px-3 text-sm text-content-muted hover:bg-bg-hover hover:text-content disabled:opacity-50"
              disabled={busy || disabled}
              onClick={() => void handleRemove()}
            >
              {removeLabel}
            </button>
          )}
        </div>
      </div>

      {hint && <p className="text-xs text-content-muted">{hint}</p>}
      {displayError && (
        <p className="text-xs text-danger" role="alert">
          {displayError}
        </p>
      )}

      <ImageEditorModal
        open={editorOpen}
        imageSrc={editorImageSrc}
        preset={preset}
        previewLabel={previewLabel}
        onClose={closeEditor}
        onConfirm={handleConfirm}
      />
    </div>
  );
}
