# DM advanced messaging

DM-only upgrades on top of [PRIVATE_MESSAGING.md](./PRIVATE_MESSAGING.md). Shared spoiler primitives live under `components/media`. Channel parity is documented in [CHANNEL_ADVANCED_MESSAGING.md](./CHANNEL_ADVANCED_MESSAGING.md).

## Features

| Feature | Behavior |
|---------|----------|
| Edit + history | Author-only; optional window (`DM_EDIT_WINDOW_SECONDS`, `0` = unlimited). Previous ciphertext stored in `DmMessageRevision` (max `DM_MAX_REVISIONS`). Visibility: `conversation` (default) or `author_admins`. |
| Quotations | `quotedMessageIds` on create; snapshot excerpt (spoiler-redacted) + FK; desktop `QuotationBlock` with jump. |
| Threads | `parentId` on replies; main timeline lists `parentId: null`. Followers via `DmThreadFollower`. Desktop `DmThreadPanel`. |
| Forward | `POST /dm/messages/forward`; new messages + `MediaMessageLink` rows (refcount); attribution without origin conversation name. |
| Pins / favorites | Shared pins (`DmPinnedMessage`); private saves (`DmSavedMessage`). DIRECT: either member may pin; GROUP: owner only. |
| Spoilers | Text via toolbar (eye icon); stored as `[spoiler]…[/spoiler]` (legacy `\|\|…\|\|` still renders). Attachment `MediaMessageLink.isSpoiler` / upload session `spoiler`. Redacted in previews, quotes, notifications. |
| Selection | Desktop multi-select → Quote / Forward (limit `DM_MULTI_SELECT_LIMIT`). |

## API

- `GET /dm/capabilities`
- `GET /dm/messages/:messageId/revisions`
- `POST /dm/messages/forward`
- `POST /dm/messages/:messageId/thread`
- `GET /dm/messages/:rootId/thread/replies`
- `POST|DELETE /dm/messages/:rootId/thread/follow`
- List messages: `around`, `parentId` query params

## Env

See `.env.example`: `DM_EDITING_*`, `DM_EDIT_HISTORY_*`, `DM_MAX_REVISIONS`, `DM_THREADS_ENABLED`, `DM_FORWARDING_ENABLED`, `DM_MULTI_SELECT_LIMIT`, `DM_SPOILERS_ENABLED`.

## Realtime

- `dm.message.updated` (includes `editedAt` / `revisionCount`)
- `dm.pin.updated` (conversation room)
- `dm.save.updated` (user room)
- `dm.thread.summary_updated` / `dm.thread.reply_created`

## Migration

`20260716180000_dm_advanced_messaging`
