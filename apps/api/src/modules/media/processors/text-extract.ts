import {
  ARCHIVE_EXTENSIONS,
  DISCOVERY_LIMITS,
  INDEXABLE_TEXT_EXTENSIONS,
  MEDIA_LIMITS,
  OFFICE_EXTENSIONS,
} from "@orrbit/shared";
import { inspectPdf } from "./document.js";
import { listZipEntries, readZipEntry } from "./zip-reader.js";

export type ExtractSegment = {
  kind: "page" | "sheet" | "slide" | "line" | "section" | "full";
  sequence: number;
  label: string | null;
  startRef: number | null;
  endRef: number | null;
  content: string;
};

export type ExtractResult = {
  extractor: string;
  language: string | null;
  codeLanguage: string | null;
  pageCount: number | null;
  sheetCount: number | null;
  slideCount: number | null;
  archiveEntryCount: number | null;
  archiveUncompressedBytes: number | null;
  hasMacros: boolean;
  previewExcerpt: string;
  segments: ExtractSegment[];
  unsupported?: boolean;
};

const MAX_TEXT = DISCOVERY_LIMITS.MAX_EXTRACTED_TEXT_BYTES;

export function normalizeExtractedText(input: string): string {
  return input
    .replace(/\u0000/g, "")
    .replace(/[\u0001-\u0008\u000B\u000C\u000E-\u001F]/g, " ")
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .trim();
}

function stripXml(xml: string): string {
  return normalizeExtractedText(
    xml
      .replace(/<w:tab\/>/g, "\t")
      .replace(/<\/w:p>/g, "\n")
      .replace(/<\/a:t>/g, "\n")
      .replace(/<[^>]+>/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'"),
  );
}

function detectCodeLanguage(ext: string): string | null {
  const map: Record<string, string> = {
    js: "javascript",
    jsx: "javascript",
    mjs: "javascript",
    cjs: "javascript",
    ts: "typescript",
    tsx: "typescript",
    py: "python",
    rb: "ruby",
    go: "go",
    rs: "rust",
    java: "java",
    kt: "kotlin",
    c: "c",
    cc: "cpp",
    cpp: "cpp",
    h: "c",
    hpp: "cpp",
    cs: "csharp",
    php: "php",
    sh: "shell",
    sql: "sql",
    json: "json",
    xml: "xml",
    yaml: "yaml",
    yml: "yaml",
    md: "markdown",
    markdown: "markdown",
    css: "css",
    html: "html",
    htm: "html",
    csv: "csv",
  };
  return map[ext] ?? null;
}

function guardCsvFormula(line: string): string {
  // Prevent spreadsheet formula execution if opened elsewhere.
  if (/^[=+\-@]/.test(line.trim())) return `'${line}`;
  return line;
}

export function extractPlainText(
  buffer: Buffer,
  ext: string,
): ExtractResult {
  const raw = buffer.subarray(0, MAX_TEXT).toString("utf8");
  let text = normalizeExtractedText(raw);
  if (ext === "csv" || ext === "tsv") {
    text = text
      .split("\n")
      .map(guardCsvFormula)
      .join("\n");
  }
  const lines = text.split("\n");
  const segments: ExtractSegment[] = [];
  const chunk = 80;
  for (let i = 0; i < lines.length; i += chunk) {
    const slice = lines.slice(i, i + chunk);
    segments.push({
      kind: "line",
      sequence: segments.length,
      label: `L${i + 1}-${i + slice.length}`,
      startRef: i + 1,
      endRef: i + slice.length,
      content: slice.join("\n").slice(0, 50_000),
    });
  }
  if (segments.length === 0) {
    segments.push({
      kind: "full",
      sequence: 0,
      label: null,
      startRef: null,
      endRef: null,
      content: text.slice(0, 50_000),
    });
  }
  return {
    extractor: "plain",
    language: null,
    codeLanguage: detectCodeLanguage(ext),
    pageCount: null,
    sheetCount: null,
    slideCount: null,
    archiveEntryCount: null,
    archiveUncompressedBytes: null,
    hasMacros: false,
    previewExcerpt: text.slice(0, DISCOVERY_LIMITS.MAX_SEARCH_EXCERPT_CHARS),
    segments,
  };
}

/** Best-effort PDF text via literal strings / Tj operators (embedded text only). */
export function extractPdfText(buffer: Buffer): ExtractResult {
  const meta = inspectPdf(buffer);
  const pageCount = Math.min(meta.pageCount ?? 1, DISCOVERY_LIMITS.MAX_PDF_PAGES);
  const latin = buffer.toString("latin1");
  const pages = latin.split(/\/Type\s*\/Page\b/).slice(1, pageCount + 1);
  const segments: ExtractSegment[] = [];
  let total = 0;

  const harvest = (chunk: string): string => {
    const parts: string[] = [];
    const re = /\((?:\\.|[^\\)])*\)\s*Tj/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(chunk)) && total < MAX_TEXT) {
      const raw = m[0].slice(1, m[0].lastIndexOf(")"));
      const decoded = raw
        .replace(/\\n/g, "\n")
        .replace(/\\r/g, "")
        .replace(/\\t/g, "\t")
        .replace(/\\\(/g, "(")
        .replace(/\\\)/g, ")")
        .replace(/\\\\/g, "\\");
      if (decoded.trim()) parts.push(decoded);
      total += decoded.length;
    }
    return normalizeExtractedText(parts.join(" "));
  };

  if (pages.length === 0) {
    const content = harvest(latin).slice(0, MAX_TEXT);
    if (content) {
      segments.push({
        kind: "page",
        sequence: 0,
        label: "Page 1",
        startRef: 1,
        endRef: 1,
        content,
      });
    }
  } else {
    pages.forEach((page, idx) => {
      if (total >= MAX_TEXT) return;
      const content = harvest(page).slice(0, MAX_TEXT - total);
      if (!content) return;
      segments.push({
        kind: "page",
        sequence: idx,
        label: `Page ${idx + 1}`,
        startRef: idx + 1,
        endRef: idx + 1,
        content,
      });
    });
  }

  const joined = segments.map((s) => s.content).join("\n");
  return {
    extractor: "pdf-embedded",
    language: null,
    codeLanguage: null,
    pageCount: meta.pageCount,
    sheetCount: null,
    slideCount: null,
    archiveEntryCount: null,
    archiveUncompressedBytes: null,
    hasMacros: false,
    previewExcerpt: joined.slice(0, DISCOVERY_LIMITS.MAX_SEARCH_EXCERPT_CHARS),
    segments,
    unsupported: segments.length === 0,
  };
}

function extractDocx(buffer: Buffer): ExtractResult {
  const entries = listZipEntries(buffer, 500);
  const doc = entries.find((e) => e.name === "word/document.xml");
  if (!doc) throw new Error("Invalid DOCX");
  const xml = readZipEntry(buffer, doc, MAX_TEXT).toString("utf8");
  const text = stripXml(xml).slice(0, MAX_TEXT);
  const hasMacros = entries.some((e) => e.name.startsWith("word/vba") || e.name.endsWith(".bin"));
  return {
    extractor: "docx",
    language: null,
    codeLanguage: null,
    pageCount: null,
    sheetCount: null,
    slideCount: null,
    archiveEntryCount: null,
    archiveUncompressedBytes: null,
    hasMacros,
    previewExcerpt: text.slice(0, DISCOVERY_LIMITS.MAX_SEARCH_EXCERPT_CHARS),
    segments: [
      {
        kind: "section",
        sequence: 0,
        label: "Document",
        startRef: 1,
        endRef: 1,
        content: text,
      },
    ],
  };
}

function extractXlsx(buffer: Buffer): ExtractResult {
  const entries = listZipEntries(buffer, 2_000);
  const shared = entries.find((e) => e.name === "xl/sharedStrings.xml");
  const sheets = entries.filter((e) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(e.name));
  const sharedText = shared
    ? stripXml(readZipEntry(buffer, shared, MAX_TEXT).toString("utf8"))
    : "";
  const sharedParts = sharedText.split("\n").filter(Boolean);
  const segments: ExtractSegment[] = [];
  let cells = 0;
  let sheetCount = 0;

  for (const sheet of sheets.slice(0, 50)) {
    if (cells >= DISCOVERY_LIMITS.MAX_SPREADSHEET_CELLS) break;
    sheetCount += 1;
    const xml = readZipEntry(buffer, sheet, MAX_TEXT).toString("utf8");
    const values: string[] = [];
    const re = /<v>([^<]*)<\/v>/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(xml)) && cells < DISCOVERY_LIMITS.MAX_SPREADSHEET_CELLS) {
      const raw = m[1] ?? "";
      const asIndex = Number(raw);
      const value =
        sharedParts.length && Number.isInteger(asIndex) && asIndex >= 0 && asIndex < sharedParts.length
          ? sharedParts[asIndex]!
          : raw;
      const safe = guardCsvFormula(value);
      if (safe.trim()) values.push(safe);
      cells += 1;
    }
    const content = normalizeExtractedText(values.join(" | ")).slice(0, 80_000);
    if (content) {
      segments.push({
        kind: "sheet",
        sequence: segments.length,
        label: sheet.name.replace("xl/worksheets/", ""),
        startRef: sheetCount,
        endRef: sheetCount,
        content,
      });
    }
  }

  const hasMacros = entries.some((e) => e.name.includes("vba") || e.name.endsWith(".bin"));
  const joined = segments.map((s) => s.content).join("\n");
  return {
    extractor: "xlsx",
    language: null,
    codeLanguage: null,
    pageCount: null,
    sheetCount,
    slideCount: null,
    archiveEntryCount: null,
    archiveUncompressedBytes: null,
    hasMacros,
    previewExcerpt: joined.slice(0, DISCOVERY_LIMITS.MAX_SEARCH_EXCERPT_CHARS),
    segments,
  };
}

function extractPptx(buffer: Buffer): ExtractResult {
  const entries = listZipEntries(buffer, 2_000);
  const slides = entries
    .filter((e) => /^ppt\/slides\/slide\d+\.xml$/i.test(e.name))
    .slice(0, DISCOVERY_LIMITS.MAX_PRESENTATION_SLIDES);
  const segments: ExtractSegment[] = [];
  slides.forEach((slide, idx) => {
    const xml = readZipEntry(buffer, slide, MAX_TEXT).toString("utf8");
    const content = stripXml(xml).slice(0, 40_000);
    if (!content) return;
    segments.push({
      kind: "slide",
      sequence: idx,
      label: `Slide ${idx + 1}`,
      startRef: idx + 1,
      endRef: idx + 1,
      content,
    });
  });
  const hasMacros = entries.some((e) => e.name.includes("vba"));
  const joined = segments.map((s) => s.content).join("\n");
  return {
    extractor: "pptx",
    language: null,
    codeLanguage: null,
    pageCount: null,
    sheetCount: null,
    slideCount: slides.length,
    archiveEntryCount: null,
    archiveUncompressedBytes: null,
    hasMacros,
    previewExcerpt: joined.slice(0, DISCOVERY_LIMITS.MAX_SEARCH_EXCERPT_CHARS),
    segments,
  };
}

export function inspectArchiveMeta(buffer: Buffer): {
  entryCount: number;
  uncompressedBytes: number;
  encrypted: boolean;
  listing: string[];
} {
  const entries = listZipEntries(buffer, MEDIA_LIMITS.ARCHIVE_MAX_ENTRIES + 1);
  if (entries.length > MEDIA_LIMITS.ARCHIVE_MAX_ENTRIES) {
    throw new Error("Archive rejected: too many entries");
  }
  let uncompressedBytes = 0;
  for (const e of entries) {
    uncompressedBytes += e.uncompressedSize;
    if (e.uncompressedSize > 0 && e.compressedSize > 0) {
      const ratio = e.uncompressedSize / Math.max(1, e.compressedSize);
      if (
        ratio > MEDIA_LIMITS.ARCHIVE_MAX_UNCOMPRESSED_RATIO &&
        e.uncompressedSize > 50 * 1024 * 1024
      ) {
        throw new Error("Archive rejected: suspicious compression ratio");
      }
    }
  }
  if (uncompressedBytes > 2 * 1024 * 1024 * 1024) {
    throw new Error("Archive rejected: uncompressed size too large");
  }
  return {
    entryCount: entries.length,
    uncompressedBytes,
    encrypted: entries.some((e) => e.encrypted),
    listing: entries
      .filter((e) => !e.name.endsWith("/"))
      .slice(0, DISCOVERY_LIMITS.MAX_ARCHIVE_LIST_ENTRIES)
      .map((e) => e.name),
  };
}

export function extractAttachmentContent(params: {
  buffer: Buffer;
  mimeType: string;
  extension: string;
  category: string;
}): ExtractResult {
  const ext = params.extension.toLowerCase().replace(/^\./, "");

  if (params.mimeType === "application/pdf" || ext === "pdf") {
    return extractPdfText(params.buffer);
  }
  if (INDEXABLE_TEXT_EXTENSIONS.has(ext) || params.mimeType.startsWith("text/")) {
    return extractPlainText(params.buffer, ext);
  }
  if (ext === "docx") return extractDocx(params.buffer);
  if (ext === "xlsx") return extractXlsx(params.buffer);
  if (ext === "pptx") return extractPptx(params.buffer);
  if (ext === "docm" || ext === "xlsm" || ext === "pptm") {
    const base =
      ext === "docm"
        ? extractDocx(params.buffer)
        : ext === "xlsm"
          ? extractXlsx(params.buffer)
          : extractPptx(params.buffer);
    return { ...base, hasMacros: true };
  }
  if (OFFICE_EXTENSIONS.has(ext) && (ext === "doc" || ext === "xls" || ext === "ppt")) {
    return {
      extractor: "legacy-office",
      language: null,
      codeLanguage: null,
      pageCount: null,
      sheetCount: null,
      slideCount: null,
      archiveEntryCount: null,
      archiveUncompressedBytes: null,
      hasMacros: true,
      previewExcerpt: "",
      segments: [],
      unsupported: true,
    };
  }
  if (params.category === "archive" || ARCHIVE_EXTENSIONS.has(ext)) {
    try {
      const meta = inspectArchiveMeta(params.buffer);
      const listing = meta.listing.join("\n");
      return {
        extractor: "archive-meta",
        language: null,
        codeLanguage: null,
        pageCount: null,
        sheetCount: null,
        slideCount: null,
        archiveEntryCount: meta.entryCount,
        archiveUncompressedBytes: meta.uncompressedBytes,
        hasMacros: false,
        previewExcerpt: listing.slice(0, DISCOVERY_LIMITS.MAX_SEARCH_EXCERPT_CHARS),
        segments: meta.encrypted
          ? []
          : [
              {
                kind: "full",
                sequence: 0,
                label: "Archive listing",
                startRef: null,
                endRef: null,
                content: listing,
              },
            ],
        unsupported: meta.encrypted,
      };
    } catch {
      return {
        extractor: "archive-meta",
        language: null,
        codeLanguage: null,
        pageCount: null,
        sheetCount: null,
        slideCount: null,
        archiveEntryCount: null,
        archiveUncompressedBytes: null,
        hasMacros: false,
        previewExcerpt: "",
        segments: [],
        unsupported: true,
      };
    }
  }

  return {
    extractor: "none",
    language: null,
    codeLanguage: null,
    pageCount: null,
    sheetCount: null,
    slideCount: null,
    archiveEntryCount: null,
    archiveUncompressedBytes: null,
    hasMacros: false,
    previewExcerpt: "",
    segments: [],
    unsupported: true,
  };
}
