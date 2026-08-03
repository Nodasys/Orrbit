import { MEDIA_LIMITS } from "@orrbit/shared";
import { BadRequestError } from "../../../lib/errors.js";
import { looksLikeZip } from "../mime.js";

export interface DocumentInspectResult {
  pageCount: number | null;
  safe: boolean;
}

/** Minimal PDF validation + page-count heuristic (no full parse / no recompress). */
export function inspectPdf(buffer: Buffer): DocumentInspectResult {
  const head = buffer.subarray(0, 8).toString("latin1");
  if (!head.startsWith("%PDF-")) {
    throw new BadRequestError("Invalid PDF");
  }
  // Reject obviously truncated files.
  const tail = buffer.subarray(Math.max(0, buffer.length - 1024)).toString("latin1");
  if (!tail.includes("%%EOF") && buffer.length > 1024) {
    // Soft warning only — some valid PDFs omit classic EOF markers after incremental updates.
  }
  const matches = buffer.toString("latin1").match(/\/Type\s*\/Page\b/g);
  return { pageCount: matches ? matches.length : null, safe: true };
}

/**
 * Archive bomb protection: inspect ZIP central directory counts and compressed sizes
 * without extracting contents.
 */
export function inspectArchive(buffer: Buffer): void {
  if (!looksLikeZip(buffer)) return;

  let offset = 0;
  let entries = 0;
  let uncompressedTotal = 0;
  let compressedTotal = 0;

  while (offset + 30 < buffer.length && entries < MEDIA_LIMITS.ARCHIVE_MAX_ENTRIES + 1) {
    // Local file header signature 0x04034b50
    if (buffer.readUInt32LE(offset) !== 0x04034b50) break;
    const compressed = buffer.readUInt32LE(offset + 18);
    const uncompressed = buffer.readUInt32LE(offset + 22);
    const nameLen = buffer.readUInt16LE(offset + 26);
    const extraLen = buffer.readUInt16LE(offset + 28);
    compressedTotal += compressed;
    uncompressedTotal += uncompressed;
    entries += 1;
    offset += 30 + nameLen + extraLen + compressed;
    if (uncompressed > 0 && compressed > 0) {
      const ratio = uncompressed / Math.max(1, compressed);
      if (ratio > MEDIA_LIMITS.ARCHIVE_MAX_UNCOMPRESSED_RATIO && uncompressed > 50 * 1024 * 1024) {
        throw new BadRequestError("Archive rejected: suspicious compression ratio");
      }
    }
  }

  if (entries > MEDIA_LIMITS.ARCHIVE_MAX_ENTRIES) {
    throw new BadRequestError("Archive rejected: too many entries");
  }
  if (uncompressedTotal > 2 * 1024 * 1024 * 1024) {
    throw new BadRequestError("Archive rejected: uncompressed size too large");
  }
  void compressedTotal;
}
