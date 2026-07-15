import type { ImageEditorPreset, ImageValidationErrorCode } from "@orrbit/shared";
import {
  validateImageDimensions,
  validateImageFileSelection,
} from "@orrbit/shared";
import { loadImageSource } from "./process-image.js";

export type ImageEditorOpenResult =
  | {
      ok: true;
      source: Awaited<ReturnType<typeof loadImageSource>>;
      preset: ImageEditorPreset;
    }
  | {
      ok: false;
      code: ImageValidationErrorCode;
    };

export async function prepareImageEditorSource(
  file: File,
  preset: ImageEditorPreset,
): Promise<ImageEditorOpenResult> {
  const selection = validateImageFileSelection(file, preset);
  if (!selection.ok) {
    return { ok: false, code: selection.code };
  }

  if (selection.isAnimated) {
    return { ok: false, code: "animated_not_supported" };
  }

  try {
    const source = await loadImageSource(file, selection.isAnimated);
    const dimensionError = validateImageDimensions(
      { width: source.width, height: source.height },
      preset,
    );
    if (dimensionError) {
      return { ok: false, code: dimensionError.code };
    }
    return { ok: true, source, preset };
  } catch {
    return { ok: false, code: "corrupted" };
  }
}

export function validationErrorMessage(
  code: ImageValidationErrorCode,
  t: (key: string, options?: Record<string, unknown>) => string,
  preset: ImageEditorPreset,
): string {
  switch (code) {
    case "invalid_type":
      return t("imageEditor.errors.invalidType");
    case "too_large":
      return t("imageEditor.errors.tooLarge", {
        maxMb: Math.round(preset.maxSourceBytes / (1024 * 1024)),
      });
    case "too_small":
      return t("imageEditor.errors.tooSmall", {
        minWidth: preset.minSourceWidth,
        minHeight: preset.minSourceHeight,
      });
    case "too_big_dimensions":
      return t("imageEditor.errors.tooBigDimensions");
    case "animated_not_supported":
      return t("imageEditor.errors.animatedNotSupported");
    case "corrupted":
    default:
      return t("imageEditor.errors.corrupted");
  }
}
