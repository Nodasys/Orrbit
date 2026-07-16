# Attachments and media system

Orrbit stores media as independent **MediaAttachment** entities. Message rows only hold encrypted text plus **MediaMessageLink** relations. Binary content lives in object storage (local filesystem or S3/MinIO), never in Postgres.

Legacy channel `Attachment` (encrypted `.enc` blobs) is unchanged. New uploads for DMs use this media domain.

## Architecture

```
Client → POST /api/media/uploads (session)
      → POST /api/media/uploads/:id (bytes) or chunked PUT
API    → magic-byte MIME detect → checksum → MediaBlob (dedupe)
      → MediaAttachment + MediaProcessingJob
Worker → Sharp / FFmpeg optimize → variants → status ready
      → socket media.attachment.updated
Client → GET /api/media/attachments/:id/content?variant=… (auth)
```

Processes:

| Process | Role |
|---------|------|
| `apps/api` | Auth, upload sessions, metadata, optional inline image processing |
| `media-worker` | Image/video/audio jobs, cleanup, Redis queue consumer |

## Database

- `MediaBlob` — deduplicated binary (SHA-256 unique, reference count)
- `MediaAttachment` — metadata, processing state, variant blob FKs
- `MediaMessageLink` — message ↔ attachment (order, caption)
- `MediaUploadSession` — resumable/idempotent uploads
- `MediaProcessingJob` — queue row with retries
- `MediaStorageSettings` — admin quotas/profiles

Migration: `apps/api/prisma/migrations/20260716160000_media_attachments`

## Upload lifecycle

1. Client validates size locally.
2. `POST /api/media/uploads` with `idempotencyKey`.
3. `POST /api/media/uploads/:sessionId` (multipart) or chunked `PUT …/chunks/:n` + `POST …/complete`.
4. Server detects MIME from bytes, rejects blocked/executables, optional antivirus hook.
5. Exact checksum dedupe reuses `MediaBlob` without revealing other users’ ownership.
6. Job queued (`queued` → `processing` → `ready` / `failed`).
7. Temporary chunks deleted after assemble; originals deleted after successful optimize unless retention is on.

`sendAsDocument: true` skips destructive image/video/audio re-encode (file kept as uploaded).

## Processing profiles

### Images (Sharp)

- Strip EXIF/GPS; apply orientation; pixel limits / decompression bomb guard.
- Classify photo / screenshot / graphic / transparent.
- Prefer AVIF (photos) or WebP (screenshots/transparency); keep PNG/JPEG only when smaller or required.
- Variants: thumbnail (~256), preview (~1080), fullscreen (~2048) when useful.
- Adaptive candidate encode: several qualities, keep smallest acceptable.

### Video (FFmpeg)

- Background only. Default max 1080p / 30 FPS / no upscale / strip metadata / faststart MP4.
- AV1 (`libsvtav1`) when `VIDEO_AV1_ENABLED=true`; otherwise H.264 + AAC.
- Poster JPEG. Compatibility rendition can be generated lazily later.

### Audio / voice

- Voice → Opus mono speech bitrate + waveform JSON (not a second audio file).
- Music → AAC when re-encode helps; skip when already efficient.

### Documents / archives

- PDF: structural check + page count heuristic; no destructive recompress by default.
- Office: preserve bytes; flag macro-enabled extensions.
- Archives: no auto-extract; zip bomb heuristics on local headers.

## Storage adapters

`ATTACHMENTS_STORAGE_DRIVER=local|s3`

Keys under `attachments/{images,videos,audio,documents,thumbnails,previews,temp,originals}/…` with non-guessable IDs.

S3/MinIO via `S3_*` env vars. Application code only uses `StorageAdapter`.

## Security

- Auth on every upload/status/download.
- DM membership required when `dmConversationId` is set.
- Never trust client MIME/filename.
- Path traversal blocked; Content-Disposition + nosniff; unsafe types download as attachment.
- SVG sanitized or rasterized; HTML/JS never inline-rendered.
- Rate limits on upload endpoints; quotas via `MediaStorageSettings`.
- Dedup must not leak “someone else already uploaded this.”

## API (authenticated)

| Method | Path | Purpose |
|--------|------|---------|
| POST | `/api/media/uploads` | Create session |
| POST | `/api/media/uploads/:id` | Simple upload |
| PUT | `/api/media/uploads/:id/chunks/:n` | Chunk |
| POST | `/api/media/uploads/:id/complete` | Finish chunks |
| DELETE | `/api/media/uploads/:id` | Cancel |
| GET | `/api/media/uploads/:id` | Status |
| GET | `/api/media/attachments/:id` | Metadata |
| GET | `/api/media/attachments/:id/content?variant=` | Stream (Range) |
| POST | `/api/media/attachments/:id/retry` | Re-queue |
| GET | `/api/media/quota` | User quota |
| GET | `/api/media/metrics` | Storage metrics |

DM send: `POST /api/dm/conversations/:id/messages` accepts `attachmentIds[]` (content may be empty).

## Environment

See `.env.example` section **Media attachments**. Raspberry Pi defaults: `VIDEO_AV1_ENABLED=false`, `VIDEO_WORKER_CONCURRENCY=1`, `FFMPEG_THREADS=1`, `IMAGE_WORKER_CONCURRENCY=1–2`.

## Commands

```bash
# Migrate
npm run prisma:deploy --workspace @orrbit/api

# Worker (local)
npm run media-worker --workspace @orrbit/api
# or
npm run dev:media-worker

# Tests
npm run test:media
npm run build:shared && npm run test:dm

# Docker
docker compose up -d --build api media-worker
```

## System dependencies

- Node 20+
- Redis (job list + existing app use)
- Postgres
- **ffmpeg / ffprobe** on media-worker hosts
- **libvips** (Sharp) — usually bundled; OS package helps on slim images
- Optional: ClamAV via `ANTIVIRUS_ENABLED` + `ANTIVIRUS_COMMAND`

## Optimized photo vs original document

| Mode | Behavior |
|------|----------|
| Default image/video/audio | Server re-encodes; drops original after success (unless retention) |
| `sendAsDocument: true` | Bytes preserved; optional PDF inspect only |

## Incomplete / deferred

- Full admin UI for `MediaStorageSettings` (API/settings row exists; UI is minimal/metrics endpoints only)
- Lazy H.264 compatibility generation on first play of AV1
- VMAF-driven encode loops (hooks exist via adaptive CRF candidates; no VMAF binary required)
- Channel message integration (schema has `channelMessageId` reserved)
- Perceptual-hash merge suggestions UI (hash stored for images; no auto-merge)

## Troubleshooting

- Jobs stuck `queued`: ensure `media-worker` is running and Redis is reachable; API with `MEDIA_INLINE_PROCESSING=true` still processes images without the worker.
- Video fails: install ffmpeg; check `MEDIA_PROCESSING_TIMEOUT_MS`.
- Sharp install fails: `npm rebuild sharp` on the target arch.
- Uploads 413: raise `ATTACHMENTS_MAX_FILE_SIZE` and Fastify multipart ceiling (already tied to that env).
