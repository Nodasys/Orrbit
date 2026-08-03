import { BadRequestError } from "./errors.js";

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG_SIGNATURE = Buffer.from([0xff, 0xd8, 0xff]);
const WEBP_RIFF = Buffer.from("RIFF", "ascii");
const WEBP_MARKER = Buffer.from("WEBP", "ascii");

export interface ImageUploadRules {
  maxBytes: number;
  minWidth: number;
  minHeight: number;
  maxWidth: number;
  maxHeight: number;
}

export interface ValidatedImageUpload {
  extension: string;
  width: number;
  height: number;
  sizeBytes: number;
}

export function detectImageMimeFromBuffer(buffer: Buffer): string | null {
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    return "image/png";
  }
  if (buffer.length >= 3 && buffer.subarray(0, 3).equals(JPEG_SIGNATURE)) {
    return "image/jpeg";
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).equals(WEBP_RIFF) &&
    buffer.subarray(8, 12).equals(WEBP_MARKER)
  ) {
    return "image/webp";
  }
  return null;
}

function readPngDimensions(buffer: Buffer): { width: number; height: number } | null {
  if (buffer.length < 24) return null;
  return {
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20),
  };
}

function readJpegDimensions(buffer: Buffer): { width: number; height: number } | null {
  let offset = 2;
  while (offset + 9 < buffer.length) {
    if (buffer[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = buffer[offset + 1];
    const length = buffer.readUInt16BE(offset + 2);
    if (
      marker === 0xc0 ||
      marker === 0xc1 ||
      marker === 0xc2 ||
      marker === 0xc3 ||
      marker === 0xc5 ||
      marker === 0xc6 ||
      marker === 0xc7 ||
      marker === 0xc9 ||
      marker === 0xca ||
      marker === 0xcb ||
      marker === 0xcd ||
      marker === 0xce ||
      marker === 0xcf
    ) {
      const height = buffer.readUInt16BE(offset + 5);
      const width = buffer.readUInt16BE(offset + 7);
      return { width, height };
    }
    offset += 2 + length;
  }
  return null;
}

function readWebpDimensions(buffer: Buffer): { width: number; height: number } | null {
  if (buffer.length < 30) return null;
  const chunk = buffer.subarray(12, 16).toString("ascii");
  if (chunk === "VP8X" && buffer.length >= 30) {
    const width = 1 + buffer.readUIntLE(24, 3);
    const height = 1 + buffer.readUIntLE(27, 3);
    return { width, height };
  }
  if (chunk === "VP8 " && buffer.length >= 30) {
    const width = buffer.readUInt16LE(26) & 0x3fff;
    const height = buffer.readUInt16LE(28) & 0x3fff;
    return { width, height };
  }
  if (chunk === "VP8L" && buffer.length >= 25) {
    const bits = buffer.readUInt32LE(21);
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >> 14) & 0x3fff) + 1;
    return { width, height };
  }
  return null;
}

export function readImageDimensions(
  buffer: Buffer,
  mimeType: string,
): { width: number; height: number } | null {
  if (mimeType === "image/png") return readPngDimensions(buffer);
  if (mimeType === "image/jpeg" || mimeType === "image/jpg") return readJpegDimensions(buffer);
  if (mimeType === "image/webp") return readWebpDimensions(buffer);
  return null;
}

const MIME_EXTENSION = new Map<string, string>([
  ["image/png", ".png"],
  ["image/jpeg", ".jpg"],
  ["image/jpg", ".jpg"],
  ["image/webp", ".webp"],
]);

export async function readMultipartBuffer(file: {
  file: AsyncIterable<Buffer | string>;
}): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of file.file) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks);
}

export function validateUploadedImageBuffer(
  buffer: Buffer,
  declaredMimeType: string,
  rules: ImageUploadRules,
): ValidatedImageUpload {
  if (buffer.length === 0) {
    throw new BadRequestError("The image could not be opened.");
  }
  if (buffer.length > rules.maxBytes) {
    throw new BadRequestError(`Image must be at most ${rules.maxBytes / (1024 * 1024)} MB`);
  }

  const detectedMime = detectImageMimeFromBuffer(buffer);
  if (!detectedMime) {
    throw new BadRequestError("Choose a JPG, PNG, or WebP image.");
  }

  const normalizedDeclared = declaredMimeType.trim().toLowerCase();
  if (
    normalizedDeclared !== detectedMime &&
    !(normalizedDeclared === "image/jpg" && detectedMime === "image/jpeg")
  ) {
    throw new BadRequestError("The uploaded file does not match its image type.");
  }

  const dimensions = readImageDimensions(buffer, detectedMime);
  if (!dimensions || dimensions.width <= 0 || dimensions.height <= 0) {
    throw new BadRequestError("The image could not be opened.");
  }

  if (dimensions.width < rules.minWidth || dimensions.height < rules.minHeight) {
    throw new BadRequestError(
      `Choose an image of at least ${rules.minWidth} × ${rules.minHeight} pixels.`,
    );
  }

  if (dimensions.width > rules.maxWidth || dimensions.height > rules.maxHeight) {
    throw new BadRequestError("The image dimensions are too large.");
  }

  const extension = MIME_EXTENSION.get(detectedMime);
  if (!extension) {
    throw new BadRequestError("Unsupported image type");
  }

  return {
    extension,
    width: dimensions.width,
    height: dimensions.height,
    sizeBytes: buffer.length,
  };
}
