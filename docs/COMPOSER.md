# Orrbit message composition & delivery

This document covers the composition block built on top of the existing media pipeline (`docs/ATTACHMENTS.md`).

## Architecture

- **Unified staging** — `useComposerAttachments` owns pending files, upload progress, spoilers, captions, original-file mode, and voice flags for channel composers.
- **Existing media stack** — uploads still go through `POST /api/media/uploads` → processing jobs → `MediaMessageLink`.
- **Capabilities** — `GET /api/composer/capabilities` drives which controls appear in the UI.
- **Server authority** — scheduled delivery and temporary/view-once consumption are enforced in Postgres + workers, never by client timers alone.

## Clipboard

- Paste images (screenshots, browser/desktop copies) stage as attachments; they are not auto-sent.
- Plain text pastes insert into the composer; HTML is not rendered.
- Text + image: both are preserved when the environment exposes both.
- Channel composer and DM composer both support file paste.

## Drag-and-drop

- Drop zones on conversation and composer shells.
- Overlay indicates channel vs thread target.
- Folders are rejected (no silent recursive upload).
- Internal text drags do not open the file overlay (`isFileDrag`).

## Attachment tray

Shows preview, size, upload/processing status, spoiler, original-file toggle, caption (images), reorder, retry, remove.

## Smart galleries

`SmartImageGallery` adapts layout for 1 / 2 / 3 / 4+ images, with a `+N` overflow tile opening `ImageViewer`. Non-image attachments render separately in the same message.

## Voice messages

1. Client records via `MediaRecorder` (prefer Opus/WebM).
2. Upload with `isVoiceMessage: true` (or `voice-` filename).
3. Server classifies as `voice`, converts with FFmpeg, stores compact waveform JSON.
4. `VoiceMessagePlayer` supports play/pause, seek via waveform, and 1× / 1.5× / 2×.

Raw temporary recordings are discarded after processing by the media cleanup worker.

## Scheduled messages

- Model: `ScheduledMessage` + `ScheduledMessageAttachment`
- API: `/api/composer/scheduled` (create, list, update, cancel, send-now)
- Worker: media-worker polls every 5s and delivers due rows through the normal `createMessage` / `createDmMessage` path (idempotent status transitions).
- Recipients never see content before delivery.
- Author-only realtime events: `scheduled.message.updated|sent|failed`.

## Temporary & view-once

Policies:

| Kind | Semantics |
|------|-----------|
| `view_once` | Per-recipient one open; sender preview does not consume |
| `expire_after_duration` | Timer starts at send |
| `expire_after_first_view` | Timer starts on first recipient open |

- Open via `POST /api/composer/temporary/:policyId/open` (atomic).
- Thumbnails, notifications, and spoiler reveals must not count as a view.
- **Limitation:** Orrbit cannot prevent screenshots or screen recording.

## Channel drafts

`ChannelDraft` stores text + reply target per `(user, channel, draftKey)` where `draftKey` is `main` or a thread root id. Attachment binaries stay in upload sessions, not browser storage.

## Environment variables

See `.env.example` under Composition / delivery controls (`VOICE_*`, `SCHEDULED_*`, `TEMPORARY_*`, `CLIPBOARD_*`, `DRAG_DROP_*`, …).

## Raspberry Pi notes

- Keep `VIDEO_WORKER_CONCURRENCY=1` and prefer Opus voice over large WAV.
- Scheduled delivery runs in the same media-worker process with higher poll priority than heavy transcodes.
- Disable AV1 and large video limits on Pi if needed.

## Known limitations

- Inbox conversation composer still has attach/voice stubs (workflow tickets, not channel/DM media).
- Client chunked uploads are capability-flagged; large-file UX may still use simple upload depending on size.
- Automatic ZIP of dropped folders is not implemented.
- Hold-to-record / slide-to-cancel gestures are not implemented; click-to-record is the supported path.
