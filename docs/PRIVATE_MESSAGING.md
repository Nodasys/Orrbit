# Private messaging

Orrbit private messaging (`dm` domain) is separate from workspace channels and from the workflow **Conversation** inbox. Instance and workspace administrators never gain access through roles—only conversation membership.

## Architecture

| Layer | Location |
|-------|----------|
| Schema | `DmConversation`, `DmMember`, `DmMessage`, relationships, blocks, drafts, … |
| API | `/api/dm/*` — `apps/api/src/modules/dm/` |
| Realtime | Socket rooms `dm:{conversationId}` + user rooms; events `dm.*` |
| Desktop | `store/dm.ts`, `components/dm/*` |
| Shared | `packages/shared/src/constants/dm.ts`, `schemas/dm.ts`, `types/dm-dto.ts` |

Reusable foundations: message encryption (`message-crypto`), Redis idempotency pattern, `connectionManager` recovery hooks, notification pipeline (`DIRECT_MESSAGE`, `DM_MESSAGE_REQUEST`, `DM_CONTACT_REQUEST`).

## Scope

- Single Orrbit installation: all users are instance members.
- Eligibility via privacy: `everyone` | `shared_workspace` | `contacts` | `nobody`.
- Conversations are account-global (not workspace-scoped). Shared workspaces appear as profile context only.

## Direct conversation uniqueness

`participantKey = min(userA,userB) + ":" + max(userA,userB)` with a unique DB constraint.

`resolveOrCreateDirect`:

1. Validate users, blocks, privacy.
2. Lookup by `participantKey`.
3. Create in a transaction if missing.
4. On unique violation (race), reload the existing conversation.

## Message requests

When the recipient’s privacy allows messaging but the sender is not a contact (and audience is not “contacts-only”), the first conversation is a **request**:

- Recipient `DmMember.acceptedAt` is null; conversation appears under Message requests.
- Before accept: no read receipts / typing to the sender; throttled `DM_MESSAGE_REQUEST` notifications.
- Accept → `acceptedAt` set, normal DM behavior.
- Decline → cooldown (`REQUEST_COOLDOWN_HOURS`).
- Block → `UserBlock` + request closed.

## Contacts

Directed `ContactRelationship` rows (`pending` / `accepted` / `declined`). Accepted contacts bypass message requests. Actions: send, accept, decline, cancel, remove, block.

## Blocking

`UserBlock` is enforced on the backend for create/send. History is preserved; composer locks; pending requests close; notifications from the blocked actor are cleared for the blocker.

## Groups

- Type `GROUP`, owner required, max `DM_LIMITS.GROUP_MAX_MEMBERS` (25).
- Default history visibility: `FROM_JOIN` (`historyCutoffAt` for new members).
- Owner cannot leave until ownership transfer.
- System messages for join/leave/add/remove/rename/ownership.

## Reliable sending & idempotency

1. Client generates `clientMessageId`.
2. Optimistic pending row in the UI.
3. Socket `dm:message:send` preferred; HTTP fallback.
4. Redis key `idempotency:dm:{userId}:{conversationId}:{clientMessageId}` + DB unique `(senderId, conversationId, clientMessageId)`.
5. Broadcast only after commit.
6. Failed sends keep the message for Retry/Delete; drafts are **not** cleared on failure.

Queue is scoped by authenticated user id so a session change never flushes another account’s queue.

## Reconnect synchronization

`connectionManager.registerRecoveryHook` restores DM subscriptions, syncs `after` cursor, refreshes unread summary, and flushes the per-user send queue. Visible history is not cleared during temporary disconnect.

## Read receipts

- Reciprocal policy: disabling send also hides others’ detailed receipts.
- Mark read only when the conversation is active, the app is focused, and a message has entered the viewed range (`POST /dm/conversations/:id/read` with `lastReadMessageId`).
- Merely opening a route does not mark read.

## Typing

Redis hash with TTL; throttled start/stop; never includes text; cleared by TTL on disconnect; respects `sendTypingIndicators`.

## Drafts

Server `DmDraft` per `(userId, conversationId)` — text + reply target. Debounced client writes. Cleared only after successful send. Scoped by account.

## Unread & badges

`DmMember.unreadCount` / `importantUnreadCount` feed `UnreadSummaryDTO.dmConversations` and important notification rows (`DIRECT_MESSAGE`). Own messages never increment unread. New activity unarchives the conversation for the recipient.

## Notifications

Integrated with the global notification system and Electron desktop click → `metadata.dmConversationId` + `messageId`. Muted conversations suppress desktop/sound while unread can remain.

## Search

Membership-scoped `searchText` contains queries (in-conversation and global DM search). History cutoffs and hide-for-me are enforced. No attachment filters.

## Privacy settings

Central resolver: `apps/api/src/modules/dm/privacy.resolver.ts`. UI preferences map into `whoCanMessageRequest`, presence/last-active audiences, read receipts, typing, shared workspaces, contact requests.

## Reporting

`DmReport` with destination `local_instance` only. Self-hosted instances do **not** silently transmit private messages to an external Orrbit platform. Context is limited to reporter-selected message IDs.

## Realtime events

`dm.conversation.created|updated`, `dm.message.created|updated|deleted`, `dm.reaction.updated`, `dm.read_state.updated`, `dm.typing.started|stopped`, `dm.request.*`, `dm.contact.updated`, `dm.block.updated`, `dm.group.*`.

Subscriptions require membership checks; clients cannot trust a raw conversation id.

## API surface (selected)

- `POST /dm/conversations/direct`, `POST /dm/conversations/group`
- `GET /dm/conversations`, `GET /dm/conversations/:id`
- `GET|POST /dm/conversations/:id/messages`
- `PATCH /dm/messages/:id`, `DELETE .../everyone`, `DELETE .../me`
- Reactions, read, draft, mute, archive, pin
- Requests, contacts, blocks
- Group member/ownership operations
- Pins, saved messages, search, reports, nicknames, private notes

## Attachments

DM messages use the media system documented in [ATTACHMENTS.md](./ATTACHMENTS.md):

1. Accept uploads out-of-band (`/api/media/uploads`).
2. Produce processed `MediaAttachment` records.
3. Attach them via `attachmentIds` when creating a `DmMessage`.

Realtime updates use `media.attachment.updated`. Optimized media is the default; `sendAsDocument` preserves originals.

## Advanced messaging

Edit history, quotations, threads, forwarding, spoilers, and pin/favorite UI are documented in [DM_ADVANCED_MESSAGING.md](./DM_ADVANCED_MESSAGING.md). Channel advanced messaging is in [CHANNEL_ADVANCED_MESSAGING.md](./CHANNEL_ADVANCED_MESSAGING.md).

## Security invariants

- Membership required for read/send/search/pin/save.
- Blocks enforced server-side.
- Removed group members cannot read later messages; `FROM_JOIN` cutoffs apply.
- Admins have no automatic DM access.
- Logs may reference message IDs / error codes only—never bodies, drafts, or private notes.
- No claim of end-to-end encryption.
