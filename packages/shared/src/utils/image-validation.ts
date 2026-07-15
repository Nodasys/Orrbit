import {
  IMAGE_ALLOWED_EXTENSIONS,
  IMAGE_ALLOWED_MIME_TYPES,
  type ImageAllowedMimeType,
  type ImageEditorPreset,
} from "../constants/image.js";

export type ImageValidationErrorCode =
  | "invalid_type"
  | "too_large"
  | "too_small"
  | "too_big_dimensions"
  | "corrupted"
  | "animated_not_supported";

export interface ImageValidationResult {
  ok: true;
  normalizedMime: ImageAllowedMimeType;
  extension: string;
  isAnimated: boolean;
}

export interface ImageValidationFailure {
  ok: false;
  code: ImageValidationErrorCode;
}

export type ValidateImageFileResult = ImageValidationResult | ImageValidationFailure;

export interface ImageDimensions {
  width: number;
  height: number;
}

const MIME_TO_EXTENSION: Record<ImageAllowedMimeType, string> = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/jpg": ".jpg",
  "image/webp": ".webp",
};

export function extensionFromFilename(filename: string): string | null {
  const lower = filename.trim().toLowerCase();
  const dot = lower.lastIndexOf(".");
  if (dot < 0) return null;
  const ext = lower.slice(dot);
  return IMAGE_ALLOWED_EXTENSIONS.includes(ext as (typeof IMAGE_ALLOWED_EXTENSIONS)[number])
    ? ext
    : null;
}

export function normalizeImageMimeType(mimeType: string): ImageAllowedMimeType | null {
  const normalized = mimeType.trim().toLowerCase();
  return IMAGE_ALLOWED_MIME_TYPES.includes(normalized as ImageAllowedMimeType)
    ? (normalized as ImageAllowedMimeType)
    : null;
}

export function isSvgMimeOrExtension(mimeType: string, filename: string): boolean {
  if (mimeType.trim().toLowerCase() === "image/svg+xml") return true;
  return filename.trim().toLowerCase().endsWith(".svg");
}

export function isGifMimeOrExtension(mimeType: string, filename: string): boolean {
  if (mimeType.trim().toLowerCase() === "image/gif") return true;
  return filename.trim().toLowerCase().endsWith(".gif");
}

/** Lightweight sync validation before decoding the image. */
export function validateImageFileSelection(
  file: Pick<File, "name" | "type" | "size">,
  preset: Pick<ImageEditorPreset, "maxSourceBytes">,
): ValidateImageFileResult {
  if (isSvgMimeOrExtension(file.type, file.name)) {
    return { ok: false, code: "invalid_type" };
  }

  const normalizedMime = normalizeImageMimeType(file.type);
  const extension = extensionFromFilename(file.name);
  if (!normalizedMime || !extension) {
    return { ok: false, code: "invalid_type" };
  }

  if (file.size <= 0 || file.size > preset.maxSourceBytes) {
    return { ok: false, code: "too_large" };
  }

  const isAnimated = isGifMimeOrExtension(file.type, file.name);
  return {
    ok: true,
    normalizedMime,
    extension,
    isAnimated,
  };
}

export function validateImageDimensions(
  dimensions: ImageDimensions,
  preset: Pick<
    ImageEditorPreset,
    "minSourceWidth" | "minSourceHeight" | "maxSourceDimension"
  >,
): ImageValidationFailure | null {
  const { width, height } = dimensions;
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return { ok: false, code: "corrupted" };
  }

  if (
    width > preset.maxSourceDimension ||
    height > preset.maxSourceDimension
  ) {
    return { ok: false, code: "too_big_dimensions" };
  }

  if (width < preset.minSourceWidth || height < preset.minSourceHeight) {
    return { ok: false, code: "too_small" };
  }

  return null;
}

export function outputFilenameForPreset(
  preset: Pick<ImageEditorPreset, "id" | "outputFormat">,
): string {
  const ext =
    preset.outputFormat === "image/png"
      ? ".png"
      : preset.outputFormat === "image/jpeg"
        ? ".jpg"
        : ".webp";
  return `${preset.id}-${Date.now()}${ext}`;
}

export function mimeToExtension(mimeType: ImageAllowedMimeType): string {
  return MIME_TO_EXTENSION[mimeType];
}

export function processedFileExtension(format: ImageEditorPreset["outputFormat"]): string {
  if (format === "image/png") return ".png";
  if (format === "image/jpeg") return ".jpg";
  return ".webp";
}
