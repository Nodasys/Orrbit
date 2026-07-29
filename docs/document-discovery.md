# Document discovery, search, browsing, and bulk download

Orrbit extends the existing media attachment pipeline with asynchronous document enrichment, PostgreSQL full-text search over extracted text, a conversation content browser, temporary bulk ZIP archives, and data-saver preferences.

Extracted text, filenames, captions, previews, and search indexes are
server-readable. The API and worker can read media plaintext. This pipeline is
not E2EE, and the database foundation rejects these media records for a future
E2EE conversation.

## Architecture

| Concern | Implementation |
| --- | --- |
| Metadata / preview / extract / index statuses | `DocumentTaskStatus` on `MediaAttachment` |
| Extracted text | `DocumentExtract` + `DocumentTextSegment` |
| Search | PostgreSQL `tsvector` (`simple` config) on segments |
| Browse | Cursor-paginated `/dm/conversations/:id/content` and `/channels/:id/content` |
| Bulk download | `BulkDownloadJob` + streaming STORE-method ZIP worker |
| Data saver | `UserPreference.preferences.dataSaver` JSON |
| Heavy work | Existing Redis media queue + bulk queue (`orrbit:bulk:jobs`) |

Message send is never blocked on indexing. Attachments become downloadable as soon as upload/processing marks them `ready`.

## Supported formats

| Format | Preview | Searchable | Notes |
| --- | --- | --- | --- |
| Images / video / voice | Existing variants | Filename / caption | No document text extract by default |
| PDF | Page count + embedded-text excerpt | Yes (embedded text) | OCR optional, off by default |
| TXT / MD / CSV / JSON / XML / YAML / code | Text excerpt | Yes | CSV formulas prefixed for safety |
| DOCX / XLSX / PPTX | Excerpt + counts | Yes | Macros flagged; never executed |
| Legacy DOC / XLS / PPT | Metadata only | No | Marked unsupported |
| ZIP archives | Entry listing (bounded) | Listing text | Bomb / traversal protections |
| Other | Generic card | Filename | Download only |

## API (authenticated)

- `GET /api/media/document-capabilities`
- `GET|PUT /api/media/data-saver`
- `GET /api/media/attachments/:id/meta`
- `GET /api/media/attachments/:id/excerpt`
- `GET /api/media/attachments/:id/search?q=`
- `POST /api/media/attachments/:id/reprocess-document`
- `GET /api/media/search?q=&filter=&conversationId=`
- `GET /api/dm/conversations/:id/content?tab=`
- `GET /api/channels/:id/content?tab=`
- `POST /api/media/bulk-downloads`
- `GET /api/media/bulk-downloads/:jobId`
- `POST /api/media/bulk-downloads/:jobId/cancel`
- `GET /api/media/bulk-downloads/:jobId/archive`

## Permissions

Search and browse queries are scoped to conversations the caller can access. Spoiler excerpts are redacted. Expired temporary and consumed view-once media are excluded from search and bulk jobs.

## Environment

See `.env.example` keys prefixed with `DOCUMENT_`, `BULK_DOWNLOAD_`, `DATA_SAVER_`, `LARGE_DOWNLOAD_`, `LOW_BANDWIDTH_`.

### Raspberry Pi defaults

Keep `DOCUMENT_WORKER_CONCURRENCY=1`, `DOCUMENT_OCR_ENABLED=false`, conservative `DOCUMENT_MAX_SIZE` / `BULK_DOWNLOAD_MAX_*`, and run the media worker separately from the API when CPU is limited.

## Realtime

- `media.attachment.updated` — includes enrichment status fields
- `media.bulk_download.updated` — owner-only job progress

## Limitations

- PDF extraction is embedded-text only (no mandatory OCR).
- No LibreOffice conversion; Office OOXML is XML-unzipped.
- Channel content search currently prioritizes DM membership authorization; channel uploader-scoped hits are limited.
- In-app PDF page viewer is excerpt/search based, not a sandboxed full PDF engine.
- Low-bandwidth video renditions require `LOW_BANDWIDTH_VIDEO_VARIANT_ENABLED` and pipeline support.
