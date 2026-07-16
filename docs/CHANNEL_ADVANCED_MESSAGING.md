# Channel advanced messaging

Near-parity with [DM_ADVANCED_MESSAGING.md](./DM_ADVANCED_MESSAGING.md) for workspace channels. Threads already existed (`parentId` + `ThreadPanel`); this layer adds spoilers, context menu, edit history, multi-quote, pins, favorites, and same-workspace forward.

## Features

| Feature | Behavior |
|---------|----------|
| Spoilers | Text via toolbar (eye icon); stored as `[spoiler]…[/spoiler]` (legacy `\|\|…\|\|` still renders). Attachment spoiler toggle. Redacted in previews, quotes, notifications. |
| Context menu | Right-click on channel messages: Reply, Quote, Thread, Edit, Forward, Favorite, Pin, Copy, Select, Delete. |
| Edit + history | Author-only; optional window (`CHANNEL_EDIT_WINDOW_SECONDS`, `0` = unlimited). Snapshots in `MessageRevision` (max `CHANNEL_MAX_REVISIONS`). Channel members can view history. |
| Quotations | `quotedMessageIds` on create; snapshot excerpt (spoiler-redacted). Desktop `QuotationBlock` with jump. |
| Pins | Shared per channel (`ChannelPinnedMessage`). Any channel member with access may pin/unpin. |
| Favorites | Private per user (`ChannelSavedMessage`). |
| Forward | `POST /messages/forward` — destinations are **other channels in the same workspace only** (not DM). |
| Selection | Desktop multi-select → Quote / Forward (limit `MESSAGE_MULTI_SELECT_LIMIT` / `CHANNEL_MULTI_SELECT_LIMIT`). |

## Out of scope

- DM ↔ channel forward
- Visual revision diffs
- Channel-scoped “thread follow” parity with DM (channel threads already use existing follow/unread)

## API

- `GET /messages/:messageId/revisions`
- `POST /messages/forward` `{ messageIds, destinationChannelIds, withAttribution? }`
- `POST\|DELETE /messages/:messageId/pin`
- `GET /channels/:channelId/pins`
- `POST\|DELETE /messages/:messageId/save`
- `GET /messages/saved`
- List messages: `around` cursor for deep links

## Env

See `.env.example`: `CHANNEL_EDIT_HISTORY_ENABLED`, `CHANNEL_EDIT_WINDOW_SECONDS`, `CHANNEL_MAX_REVISIONS`, `CHANNEL_FORWARDING_ENABLED`, `CHANNEL_MULTI_SELECT_LIMIT`, `CHANNEL_SPOILERS_ENABLED`.

## Realtime

- `message.updated` (includes `revisionCount` when edited)
- `message.pin.updated` (channel room)
- `message.save.updated` (user room)

## Migration

`20260716190000_channel_advanced_messaging`

## Desktop UX

Most actions live on **right-click** of a channel message. Pins / Favorites open from the channel header. Multi-select toolbar appears above the composer.
