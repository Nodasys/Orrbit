import type { DocumentCapabilitiesDTO } from "@orrbit/shared";
import { DISCOVERY_LIMITS } from "@orrbit/shared";
import { env } from "../../config/env.js";

export function getDocumentCapabilities(): DocumentCapabilitiesDTO {
  return {
    documentPreviewsEnabled: env.DOCUMENT_PREVIEWS_ENABLED,
    pdfPreviewEnabled: env.PDF_PREVIEW_ENABLED,
    officePreviewEnabled: env.OFFICE_PREVIEW_ENABLED,
    archivePreviewEnabled: env.ARCHIVE_PREVIEW_ENABLED,
    documentSearchEnabled: env.DOCUMENT_SEARCH_ENABLED,
    ocrEnabled: env.DOCUMENT_OCR_ENABLED,
    bulkDownloadEnabled: env.BULK_DOWNLOAD_ENABLED,
    bulkMaxItems: env.BULK_DOWNLOAD_MAX_ITEMS,
    bulkMaxTotalBytes: env.BULK_DOWNLOAD_MAX_TOTAL_BYTES,
    bulkMaxArchiveBytes: env.BULK_DOWNLOAD_MAX_ARCHIVE_BYTES,
    dataSaverEnabled: env.DATA_SAVER_ENABLED,
    lowBandwidthVideoVariantEnabled: env.LOW_BANDWIDTH_VIDEO_VARIANT_ENABLED,
    largeDownloadWarningBytes: env.LARGE_DOWNLOAD_WARNING_BYTES,
    maxIndexedDocumentBytes: env.DOCUMENT_MAX_SIZE,
    maxPdfPages: env.DOCUMENT_MAX_PAGES,
    supportedIndexedFormats: [
      "pdf",
      "txt",
      "md",
      "csv",
      "json",
      "xml",
      "yaml",
      "docx",
      "xlsx",
      "pptx",
      "source",
    ],
    supportedPreviewFormats: ["pdf", "txt", "md", "csv", "json", "xml", "yaml", "source", "zip"],
    searchBackend: "postgres_fts",
  };
}

void DISCOVERY_LIMITS;
