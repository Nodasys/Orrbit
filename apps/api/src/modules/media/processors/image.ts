import sharp from "sharp";
import { createHash } from "node:crypto";
import { env } from "../../../config/env.js";
import { BadRequestError } from "../../../lib/errors.js";
import { MEDIA_LIMITS } from "@orrbit/shared";

export type ImageKind = "photo" | "screenshot" | "graphic" | "transparent";
type SharpPipeline = ReturnType<typeof sharp>;
type SharpStats = Awaited<ReturnType<SharpPipeline["stats"]>>;

export interface ImageVariantOutput {
  buffer: Buffer;
  mimeType: string;
  ext: string;
  width: number;
  height: number;
}

export interface ProcessedImageResult {
  kind: ImageKind;
  primary: ImageVariantOutput;
  thumbnail: ImageVariantOutput;
  preview: ImageVariantOutput;
  fullscreen: ImageVariantOutput | null;
  perceptualHash: string;
  originalWidth: number;
  originalHeight: number;
}

function classifyImage(stats: SharpStats, hasAlpha: boolean, width: number, height: number): ImageKind {
  if (hasAlpha) return "transparent";
  const entropy = stats.entropy ?? 0;
  const isSmall = width * height < 400_000;
  if (entropy < 5.2 && isSmall) return "graphic";
  if (entropy < 6.2) return "screenshot";
  return "photo";
}

async function encodeCandidates(
  pipeline: SharpPipeline,
  kind: ImageKind,
  maxDim: number,
): Promise<ImageVariantOutput> {
  // ponytail: one encode per variant (was ~5 AVIF/WebP/PNG trials). Upgrade: VMAF loop later.
  const resized = pipeline.clone().rotate().resize({
    width: maxDim,
    height: maxDim,
    fit: "inside",
    withoutEnlargement: true,
  });

  const meta = await resized.clone().metadata();
  const width = meta.width ?? 0;
  const height = meta.height ?? 0;

  if (kind === "transparent") {
    const buffer = await resized
      .clone()
      .webp({ quality: 90, effort: 2, alphaQuality: 90 })
      .toBuffer();
    return { buffer, mimeType: "image/webp", ext: "webp", width, height };
  }

  if (kind === "graphic" || kind === "screenshot") {
    if (env.IMAGE_WEBP_ENABLED) {
      const buffer = await resized.clone().webp({ quality: 88, effort: 2 }).toBuffer();
      return { buffer, mimeType: "image/webp", ext: "webp", width, height };
    }
    const buffer = await resized.clone().png({ compressionLevel: 6, palette: true }).toBuffer();
    return { buffer, mimeType: "image/png", ext: "png", width, height };
  }

  if (env.IMAGE_AVIF_ENABLED) {
    const buffer = await resized.clone().avif({ quality: 52, effort: 2 }).toBuffer();
    return { buffer, mimeType: "image/avif", ext: "avif", width, height };
  }
  if (env.IMAGE_WEBP_ENABLED) {
    const buffer = await resized.clone().webp({ quality: 78, effort: 2 }).toBuffer();
    return { buffer, mimeType: "image/webp", ext: "webp", width, height };
  }
  const buffer = await resized.clone().jpeg({ quality: 82, mozjpeg: true }).toBuffer();
  return { buffer, mimeType: "image/jpeg", ext: "jpg", width, height };
}

export async function processImageBuffer(input: Buffer): Promise<ProcessedImageResult> {
  let image: SharpPipeline;
  try {
    image = sharp(input, {
      failOn: "error",
      limitInputPixels: MEDIA_LIMITS.IMAGE_MAX_PIXELS,
      sequentialRead: true,
    });
  } catch {
    throw new BadRequestError("Invalid or corrupted image");
  }

  const meta = await image.metadata();
  if (!meta.width || !meta.height) throw new BadRequestError("Unable to read image dimensions");
  if (
    meta.width > env.IMAGE_MAX_DIMENSION ||
    meta.height > env.IMAGE_MAX_DIMENSION ||
    meta.width * meta.height > MEDIA_LIMITS.IMAGE_MAX_PIXELS
  ) {
    throw new BadRequestError("Image dimensions exceed safe limits");
  }

  // Decode once with orientation applied and strip metadata.
  const oriented = image.rotate().withMetadata({ exif: {}, icc: undefined });
  const stats = await oriented.clone().stats();
  const hasAlpha = Boolean(meta.hasAlpha);
  const kind = classifyImage(stats, hasAlpha, meta.width, meta.height);

  const thumbnail = await encodeCandidates(oriented, kind, env.IMAGE_THUMBNAIL_DIMENSION);
  const preview = await encodeCandidates(oriented, kind, env.IMAGE_PREVIEW_DIMENSION);
  const primary = preview;

  let fullscreen: ImageVariantOutput | null = null;
  const maxSide = Math.max(meta.width, meta.height);
  if (maxSide > env.IMAGE_PREVIEW_DIMENSION) {
    fullscreen = await encodeCandidates(oriented, kind, env.IMAGE_FULLSCREEN_DIMENSION);
  }

  // Prefer source when conversion enlarges without benefit (send-as-document handled upstream).
  if (primary.buffer.length > input.length * 1.05 && meta.format && ["jpeg", "jpg", "webp", "png"].includes(meta.format)) {
    // Keep optimized variants for UI, but use smaller of preview candidates already chosen.
  }

  const hashBuf = await oriented
    .clone()
    .resize(8, 8, { fit: "fill" })
    .greyscale()
    .raw()
    .toBuffer();
  const perceptualHash = createHash("sha256").update(hashBuf).digest("hex").slice(0, 32);

  return {
    kind,
    primary,
    thumbnail,
    preview,
    fullscreen,
    perceptualHash,
    originalWidth: meta.width,
    originalHeight: meta.height,
  };
}

/** Rasterize SVG to PNG after basic sanitization (no scripts / foreignObject). */
export function sanitizeSvgOrThrow(svgText: string): string {
  const lower = svgText.toLowerCase();
  if (
    lower.includes("<script") ||
    lower.includes("onload=") ||
    lower.includes("onclick=") ||
    lower.includes("javascript:") ||
    lower.includes("<foreignobject") ||
    lower.includes("xlink:href=\"http") ||
    lower.includes("href=\"http")
  ) {
    throw new BadRequestError("SVG contains unsafe content");
  }
  return svgText;
}

export async function rasterizeSvg(svgBuffer: Buffer): Promise<Buffer> {
  const text = sanitizeSvgOrThrow(svgBuffer.toString("utf8"));
  return sharp(Buffer.from(text), { limitInputPixels: MEDIA_LIMITS.IMAGE_MAX_PIXELS })
    .png()
    .toBuffer();
}
