# Attachments and media system

Orrbit stores current media as independent **MediaAttachment** entities.
Current message bodies may use server-held application encryption, while
**MediaMessageLink** relations and media metadata remain server-readable.
Binary content lives in object storage (local filesystem or S3/MinIO), never
in Postgres.

Legacy channel `Attachment` (application-encrypted `.enc` blobs using a
server-held key) is unchanged. New channel and DM uploads use this media
domain. Neither path is end-to-end encrypted.

## Architecture

```
Client → POST /api/media/uploads (session)
      → POST /api/media/uploads/:id (bytes) or chunked PUT
API    → exact-size assemble → magic-byte MIME detect → risk scan/quarantine
      → checksum → MediaBlob (private dedupe)
      → MediaAttachment + MediaProcessingJob
Worker → Sharp / FFmpeg optimize → variants → status ready
      → socket media.attachment.updated
Client → GET /api/media/attachments/:id/content?variant=… (auth)
```

Processes:

| Process | Role |
|---------|------|
| `apps/api` | Auth, atomic quota reservation, upload sessions, metadata, delivery |
| `media-worker` | Image/video/audio jobs, bounded cleanup, PostgreSQL queue consumer with Redis acceleration |

## Database

- `MediaBlob` — deduplicated binary (SHA-256 unique, reference count)
- `MediaAttachment` — metadata, processing state, variant blob FKs
- `MediaMessageLink` — message ↔ attachment (order, caption)
- `MediaUploadSession` — resumable/idempotent uploads
- `MediaUploadChunk` — one authoritative row per chunk (works with local or S3 storage)
- `MediaQuotaUsage` — locked user/workspace/server stored and reserved-byte counters
- `MediaProcessingJob` — queue row with retries
- `MediaStorageSettings` — admin quotas/profiles

Foundation migration: `apps/api/prisma/migrations/20260728220000_media_quota_abuse_foundation`

## Upload lifecycle

1. Client validates size locally.
2. `POST /api/media/uploads` with `idempotencyKey`.
3. `POST /api/media/uploads/:sessionId` (multipart) or chunked `PUT …/chunks/:n` + `POST …/complete`.
4. Every chunk must have the exact expected size. Repeated identical chunk writes are idempotent; conflicting writes are rejected.
5. Completion is compare-and-set claimed, verifies exact total size and optional SHA-256, then deletes chunk objects only after commit.
6. Server detects MIME from bytes, rejects blocked/executables, and records an explicit scan result.
7. Rejected files and risky documents/archives/SVGs when scanning is unavailable are quarantined and cannot be linked or downloaded. Safe image/video/audio may proceed with `scanStatus=unavailable`.
8. Exact checksum dedupe reuses `MediaBlob` without revealing other users’ ownership.
9. Job queued (`queued` → `processing` → `ready` / `failed`).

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

Keys under `attachments/{images,videos,audio,documents,thumbnails,previews,temp,originals,quarantine}/…` with non-guessable IDs.

S3/MinIO uses `S3_*` variables. `S3_SERVER_SIDE_ENCRYPTION=AES256`
is the default and requests SSE-S3 for every object. An explicit value of
`none` records `external_unverified`; it exists for providers or isolated test
environments without a KMS and must not be described as storage encryption.
Local storage also records `external_unverified`; use an encrypted host
volume/filesystem when at-rest protection is required. Application code only
uses `StorageAdapter`.

## Security

The two storage paths have different at-rest properties:

- Legacy `.enc` objects use Orrbit application-level encryption with a
  server-held key. The API can decrypt them after authorization.
- New `MediaAttachment` objects are not encrypted by Orrbit application code.
  Local storage requires an encrypted filesystem/volume for storage
  protection. S3/MinIO writes request SSE-S3 (`AES256`). The API and worker can
  access plaintext for MIME validation, malware checks, transcoding,
  thumbnails, poster frames, waveforms, extraction, and previews.
- Filenames, captions, dimensions, duration, checksums, extraction text, and
  derived-object metadata are server-readable where the current pipeline uses
  them.

This is the distinction between
`Encrypted at rest — readable by the Orrbit server` and
`Protected by storage encryption`. Neither is E2EE. The foundation migration
rejects `MediaAttachment` writes for a future E2EE conversation; no E2EE
attachment format or production upload route exists.

- Message media is excluded from `/uploads`; only avatars and workspace icons remain public.
- Auth and current DM/channel membership are checked on every upload/status/download. Membership removal takes effect immediately because downloads are `private, no-store`.
- Never trust client MIME/filename.
- Path traversal blocked; Content-Disposition + nosniff; unsafe types download as attachment.
- SVG sanitized or rasterized; HTML/JS never inline-rendered.
- Redis-atomic burst and sustained limits cover session/byte volume, chunks, completion and downloads. Redis failure is fail-closed with `503 ABUSE_PROTECTION_UNAVAILABLE`.
- Session creation reserves user/workspace/server quota under PostgreSQL advisory locks. Cancellation, expiry and finalization release it; startup and cleanup reconcile counters.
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
| GET | `/api/operations/media/cleanup-preview` | Operator-only dry-run cleanup report |
| POST | `/api/operations/media/cleanup` | Reauthenticated bounded cleanup |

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
npm run test:abuse
TEST_DATABASE_URL=postgresql://.../orrbit_media_test npm run test:media:quota
TEST_DATABASE_URL=postgresql://.../orrbit_media_test npm run test:media:uploads
npm run build:shared && npm run test:dm

# Disposable PostgreSQL + real storage workflows
npm run test:media:local
npm run test:media:minio

# Docker
docker compose up -d --build api media-worker
```

The MinIO Compose profile is test-only. See
`docs/MEDIA_STORAGE_VALIDATION.md` for passed cases and remaining processor,
backup, native-multipart, and KMS evidence.

## System dependencies

- Node 20+
- Redis (rate limits and queue acceleration; PostgreSQL remains authoritative for jobs)
- Postgres
- **ffmpeg / ffprobe** on media-worker hosts
- **libvips** (Sharp) — usually bundled; OS package helps on slim images
- Optional: ClamAV via `ANTIVIRUS_ENABLED` + `ANTIVIRUS_COMMAND`

## Retention, backup, and operations

- The worker runs cleanup every 15 minutes in batches. Operators should preview before manual cleanup; dry-run never mutates database rows or objects.
- Expired/cancelled sessions release reservations and remove recorded chunk objects. Attachments first enter `pending_deletion`; shared blobs are released once per distinct blob ID and deleted only after their reference count reaches zero and the grace period expires.
- Unreferenced blobs left by a process crash are reported, marked orphaned after one hour, then reclaimed by a later bounded pass.
- Local media is inside the uploads backup source. For S3/MinIO, set `BACKUP_STORAGE_SOURCE` to an rclone source; a database-only backup cannot restore media.
- Monitor `/api/operations/overview` and `/api/metrics` for active/abandoned uploads, quarantine count, pending reports, stored/reserved bytes, processing backlog, rate-limit rejection/fail-closed counters, storage space and backup state.
- Recovery order is PostgreSQL, encryption/config secrets, media storage, API, then media-worker. Run quota reconciliation after any manual storage/database repair (API startup does this automatically).

## Optimized photo vs original document

| Mode | Behavior |
|------|----------|
| Default image/video/audio | Server re-encodes; drops original after success (unless retention) |
| `sendAsDocument: true` | Bytes preserved; optional PDF inspect only |

## Deliberate limits

- Quotas are enforced and visible in the operator API; editing `MediaStorageSettings` still uses database/admin tooling rather than a dedicated form.
- Lazy H.264 compatibility generation on first play of AV1
- VMAF-driven encode loops (hooks exist via adaptive CRF candidates; no VMAF binary required)
- Perceptual-hash merge suggestions UI (hash stored for images; no auto-merge)
- Local application-level file encryption is not implemented because it would break efficient range reads; deploy local storage on an encrypted volume. S3 uses SSE-S3.

See [SECURITY_CAPABILITIES.md](./SECURITY_CAPABILITIES.md) for the per-data-type
security matrix and [E2EE_ARCHITECTURE.md](./E2EE_ARCHITECTURE.md) for the
blocked future attachment design.

## Troubleshooting

- Jobs stuck `queued`: ensure `media-worker` is running. Redis loss increases polling latency but does not lose durable PostgreSQL jobs.
- Uploads return `503 ABUSE_PROTECTION_UNAVAILABLE`: restore Redis; abuse-sensitive writes deliberately fail closed.
- Risky files remain quarantined: configure and verify `ANTIVIRUS_COMMAND`, then retry with a new upload after scanner recovery.
- Video fails: install ffmpeg; check `MEDIA_PROCESSING_TIMEOUT_MS`.
- Sharp install fails: `npm rebuild sharp` on the target arch.
- Uploads 413: raise `ATTACHMENTS_MAX_FILE_SIZE` and Fastify multipart ceiling (already tied to that env).
