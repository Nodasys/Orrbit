import type { CropAreaPixels, ImageEditorPreset } from "@orrbit/shared";
import { normalizeCropArea, outputFilenameForPreset } from "@orrbit/shared";

function toRadian(value: number): number {
  return (value * Math.PI) / 180;
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.addEventListener("load", () => resolve(image));
    image.addEventListener("error", () => reject(new Error("The image could not be opened.")));
    image.crossOrigin = "anonymous";
    image.src = src;
  });
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  type: string,
  quality: number,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error("The image could not be processed."));
          return;
        }
        resolve(blob);
      },
      type,
      quality,
    );
  });
}

export async function processCroppedImage(
  imageSrc: string,
  pixelCrop: CropAreaPixels,
  preset: Pick<
    ImageEditorPreset,
    "outputWidth" | "outputHeight" | "outputFormat" | "outputQuality" | "id"
  >,
  rotation = 0,
): Promise<File> {
  const crop = normalizeCropArea(pixelCrop);
  const image = await loadImageElement(imageSrc);
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("The image could not be processed.");
  }

  const maxSize = Math.max(image.width, image.height);
  const safeArea = 2 * ((maxSize / 2) * Math.sqrt(2));

  canvas.width = safeArea;
  canvas.height = safeArea;

  context.translate(safeArea / 2, safeArea / 2);
  context.rotate(toRadian(rotation));
  context.translate(-safeArea / 2, -safeArea / 2);
  context.drawImage(
    image,
    safeArea / 2 - image.width / 2,
    safeArea / 2 - image.height / 2,
  );

  const croppedCanvas = document.createElement("canvas");
  croppedCanvas.width = preset.outputWidth;
  croppedCanvas.height = preset.outputHeight;
  const croppedContext = croppedCanvas.getContext("2d");
  if (!croppedContext) {
    throw new Error("The image could not be processed.");
  }

  croppedContext.drawImage(
    canvas,
    safeArea / 2 - image.width / 2 + crop.x,
    safeArea / 2 - image.height / 2 + crop.y,
    crop.width,
    crop.height,
    0,
    0,
    preset.outputWidth,
    preset.outputHeight,
  );

  const blob = await canvasToBlob(
    croppedCanvas,
    preset.outputFormat,
    preset.outputQuality,
  );

  return new File([blob], outputFilenameForPreset(preset), {
    type: preset.outputFormat,
    lastModified: Date.now(),
  });
}

export async function loadImageSource(
  file: File,
  isAnimated: boolean,
): Promise<{
  objectUrl: string;
  width: number;
  height: number;
  isAnimated: boolean;
}> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const response = await fetch(objectUrl);
    const blob = await response.blob();
    const bitmap = await createImageBitmap(blob, { imageOrientation: "from-image" });
    const width = bitmap.width;
    const height = bitmap.height;
    bitmap.close();
    if (width <= 0 || height <= 0) {
      throw new Error("corrupted");
    }
    return { objectUrl, width, height, isAnimated };
  } catch {
    URL.revokeObjectURL(objectUrl);
    throw new Error("corrupted");
  }
}

export function revokeImageSource(objectUrl: string | null | undefined): void {
  if (objectUrl) URL.revokeObjectURL(objectUrl);
}
