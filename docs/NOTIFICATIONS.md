# Orrbit notification system

## Architecture

Notifications are **user-facing activity events**, not infrastructure alerts.

```
Message commit
  → notifyMessageRecipients (async)
  → policy resolver (prefs / mute / DND / active view)
  → ChannelReadState bump (unread / important)
  → Notification row (when persistByDefault or mention-like)
  → Socket.IO user:{id} events
  → Desktop badge + optional OS notification
```

Hosting mode (Raspberry Pi, local server, future central host) does not change this pipeline. The API is the source of truth; the desktop client synchronizes.

## Type registry

See `packages/shared/src/constants/notifications.ts` (`NOTIFICATION_TYPE_REGISTRY`).

Implemented today:

| Type | Important badge | Persist | Notes |
|------|-----------------|---------|-------|
| CHANNEL_MESSAGE | no | no | unread red dot only |
| PERSONAL_MENTION | yes | yes | structured `mentionedUserIds` |
| MESSAGE_REPLY | yes | yes | reply-to author |
| THREAD_REPLY | no* | yes | followers of thread |
| CONVERSATION_MENTION | yes | yes | conversation inbox |
| FOLLOWED_CONVERSATION_REPLY | no | yes | followed conversations |
| DIRECT_MESSAGE | yes | yes | current DM preview policy; mode-aware |
| DM_MESSAGE_REQUEST | yes | yes | direct-message request |
| Security / membership / admin | varies | yes | permission-gated where needed |

Role/everyone/here mentions remain registry entries without every generation
surface. Direct-message notifications are generated today.

## Priority

`low` | `normal` | `high` | `urgent` — influences badge eligibility, desktop delivery, and sorting. Ordinary channel activity is `low` and never numeric on the taskbar.

## Preference hierarchy

1. Temporary channel mute  
2. Explicit channel mode (`all` / `mentions` / `nothing` / `inherit`)  
3. Temporary workspace mute  
4. Explicit workspace mode  
5. Global user preferences  
6. System defaults  

Resolver: `apps/api/src/modules/notifications/policy.resolver.ts`.

## Mentions

Personal mentions use validated UUID lists (`mentionedUserIds`), not substring matching. Email-like text does not notify. Sender never notifies themselves. Duplicate user IDs collapse via `Set`.

## Deduplication

Key: `msg:{messageId}:{userId}`. Precedence: personal mention > conversation mention > reply > thread reply > channel message (`pickHighestPriorityType`).

## Read / unread model

- `ChannelReadState`: `unreadCount`, `importantUnreadCount`, `lastReadMessageId`
- `Notification.readAt` / `dismissedAt`
- Conversation participant `unreadCount` remains for inbox conversations

Opening a channel marks that channel read (latest loaded message). Mark-as-read APIs also exist for workspace and global.

## Badge model

- No activity → no badge  
- Ordinary unread → red **dot**  
- Important unread (mentions, replies, …) → numeric **1–99+**  
- Taskbar / dock uses the same rule (Electron overlay icon on Windows)

## Desktop delivery

- Electron `Notification` API via IPC (`desktop-notifications.ts`)  
- Suppressed when DND, muted, or active focused channel  
- Click focuses window and navigates to the message  
- Desktop delivery ≠ read
- Activation payloads contain opaque IDs and commands, not message text.

Current `SERVER_ENCRYPTED` notifications may store a plaintext preview of up to
280 characters and apply the existing preview/sender/generic user preference.
For a future `END_TO_END_ENCRYPTED` event the server writes a null preview and
the desktop displays “New encrypted message.” Windows lock state forces generic
text in the Electron main process even if the renderer requests a preview.

## Realtime + sync

Events: `notification:created`, `notification:read`, `notification:dismissed`, `unread_state:updated`.

After reconnect / restart: `GET /notifications/unread-summary` restores badges; notification center list is refetched. Old events are not replayed as OS banners.

## Do not disturb

Presence `do_not_disturb` or scheduled DND in preferences: store + badge, no sound, no desktop banner.

## Mutes

`NotificationMute` with optional `mutedUntil`. Mentions still persist unless `suppressMentionsWhileMuted`.

## External providers (future)

Abstractions later: email, Discord, Telegram, webhook. Not required for v1. Keep provider interface out of the hot message path until configured.

## Adding a type

1. Add to `NOTIFICATION_TYPES` + registry  
2. Set `implemented: true` only when generation is wired  
3. Extend policy `typeEnabled`  
4. Emit from the owning service after DB commit  
5. Add i18n label under `notifications.types.*`  
6. Add policy / integration tests  

## Behavior matrix (core)

| Event | Persist | Dot | Number | Desktop | Sound | DND |
|-------|---------|-----|--------|---------|-------|-----|
| Channel message | no | yes | no | no* | no | store unread only |
| Personal mention | yes | — | yes | yes | yes | store, no desktop |
| Reply | yes | — | yes | yes | yes | store, no desktop |
| Active channel view | maybe | no | no | no | no | n/a |

\* Desktop for ordinary messages only if mode is `all` and type is not `CHANNEL_MESSAGE` (ordinary channel traffic stays silent by default).
