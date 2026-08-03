import type { MediaCategory } from "@orrbit/shared";
import { MEDIA_BLOCKED_EXTENSIONS } from "@orrbit/shared";
import { fileTypeFromBuffer } from "file-type";

const EXT_TO_CATEGORY: Record<string, MediaCategory> = {
  jpg: "image",
  jpeg: "image",
  png: "image",
  webp: "image",
  avif: "image",
  gif: "image",
  svg: "image",
  heic: "image",
  heif: "image",
  mp4: "video",
  webm: "video",
  mov: "video",
  mkv: "video",
  avi: "video",
  mp3: "audio",
  wav: "audio",
  ogg: "audio",
  opus: "audio",
  m4a: "audio",
  aac: "audio",
  flac: "audio",
  pdf: "document",
  doc: "document",
  docx: "document",
  xls: "document",
  xlsx: "document",
  ppt: "document",
  pptx: "document",
  txt: "document",
  csv: "document",
  json: "document",
  md: "document",
  rtf: "document",
  zip: "archive",
  rar: "archive",
  "7z": "archive",
  tar: "archive",
  gz: "archive",
  tgz: "archive",
};

const MIME_TO_CATEGORY: Record<string, MediaCategory> = {
  "image/jpeg": "image",
  "image/png": "image",
  "image/webp": "image",
  "image/avif": "image",
  "image/gif": "image",
  "image/svg+xml": "image",
  "video/mp4": "video",
  "video/webm": "video",
  "video/quicktime": "video",
  "video/x-matroska": "video",
  "audio/mpeg": "audio",
  "audio/mp4": "audio",
  "audio/ogg": "audio",
  "audio/webm": "audio",
  "audio/wav": "audio",
  "audio/flac": "audio",
  "application/pdf": "document",
  "application/msword": "document",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "document",
  "application/vnd.ms-excel": "document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "document",
  "application/vnd.ms-powerpoint": "document",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "document",
  "text/plain": "document",
  "text/csv": "document",
  "application/json": "document",
  "application/zip": "archive",
  "application/x-7z-compressed": "archive",
  "application/x-rar-compressed": "archive",
  "application/gzip": "archive",
  "application/x-tar": "archive",
};

const TEXT_LIKE = new Set([
  "txt",
  "csv",
  "json",
  "md",
  "ts",
  "tsx",
  "js",
  "jsx",
  "css",
  "html",
  "xml",
  "yml",
  "yaml",
  "toml",
  "py",
  "rs",
  "go",
  "java",
  "c",
  "cpp",
  "h",
  "sql",
  "sh",
]);

export function extensionOf(filename: string): string {
  const base = filename.split(/[/\\]/).pop() ?? filename;
  const dot = base.lastIndexOf(".");
  if (dot <= 0) return "";
  return base.slice(dot + 1).toLowerCase();
}

export function sanitizeFilename(filename: string): string {
  const base = (filename.split(/[/\\]/).pop() ?? "file")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/[<>:"|?*]/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);
  return base || "file";
}

export function isBlockedExtension(ext: string): boolean {
  return (MEDIA_BLOCKED_EXTENSIONS as readonly string[]).includes(ext.toLowerCase());
}

export function categoryFromMimeOrExt(mime: string, ext: string): MediaCategory {
  return (
    MIME_TO_CATEGORY[mime] ?? EXT_TO_CATEGORY[ext] ?? (TEXT_LIKE.has(ext) ? "document" : "other")
  );
}

/** MediaRecorder audio-only webm is often sniffed as video/webm — force voice when hinted. */
export function coerceVoiceCategory(
  category: MediaCategory,
  opts: {
    isVoiceMessage?: boolean;
    filename?: string;
    clientMimeType?: string | null;
    detectedMime?: string;
    detectedExt?: string;
  },
): MediaCategory {
  const voiceHint =
    opts.isVoiceMessage ||
    (opts.filename ?? "").toLowerCase().startsWith("voice-") ||
    opts.clientMimeType?.startsWith("audio/webm") ||
    opts.clientMimeType === "audio/ogg" ||
    opts.clientMimeType === "audio/mp4";
  if (!voiceHint) return category;

  const mime = opts.detectedMime ?? "";
  const ext = (opts.detectedExt ?? "").toLowerCase();
  if (
    category === "audio" ||
    category === "other" ||
    category === "video" ||
    mime === "video/webm" ||
    mime === "audio/webm" ||
    ext === "webm" ||
    ext === "ogg" ||
    ext === "opus" ||
    ext === "m4a"
  ) {
    return "voice";
  }
  return category;
}

export async function detectMimeFromBuffer(
  buffer: Buffer,
  fallbackExt: string,
): Promise<{ mime: string; ext: string }> {
  const detected = await fileTypeFromBuffer(buffer);
  if (detected) {
    return { mime: detected.mime, ext: detected.ext };
  }
  // Text-like files have no magic bytes; allow when extension is known text.
  if (TEXT_LIKE.has(fallbackExt) || fallbackExt === "svg") {
    if (fallbackExt === "svg") return { mime: "image/svg+xml", ext: "svg" };
    if (fallbackExt === "json") return { mime: "application/json", ext: "json" };
    if (fallbackExt === "csv") return { mime: "text/csv", ext: "csv" };
    return { mime: "text/plain", ext: fallbackExt || "txt" };
  }
  return { mime: "application/octet-stream", ext: fallbackExt || "bin" };
}

export function isMacroEnabledOffice(ext: string): boolean {
  return ["docm", "xlsm", "pptm"].includes(ext.toLowerCase());
}

export function mimeTypesConsistent(
  clientMimeType: string | null | undefined,
  detectedMimeType: string,
  isVoiceMessage = false,
): boolean {
  const client = clientMimeType?.split(";")[0]?.trim().toLowerCase();
  const detected = detectedMimeType.toLowerCase();
  if (!client || client === "application/octet-stream" || client === detected) return true;
  if (client === "image/jpg" && detected === "image/jpeg") return true;
  return (
    isVoiceMessage &&
    ((client === "audio/webm" && detected === "video/webm") ||
      (client === "audio/mp4" && detected === "video/mp4"))
  );
}

/** ZIP local file header signature used for archive bomb heuristics. */
export function looksLikeZip(buffer: Buffer): boolean {
  return buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b;
}
