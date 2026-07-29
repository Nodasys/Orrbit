# Synchronization and authorization foundations

## Ordering and delivery

Orrbit keeps PostgreSQL as the current-state authority. `SyncEvent` is a
durable change journal, not an event-sourced replacement for relational
tables.

Ordering is scoped:

- `workspace:<workspaceId>` for workspace, channel, membership, role, channel
  message, thread and reaction changes.
- `user:<userId>` for private account state such as read markers and mutes.

`SyncScope.nextSequence` is incremented in the same database transaction as
the business write and its `SyncEvent`. There is deliberately no global
sequence. Socket.IO publishes the serialized durable event on `sync:event`.
An unpublished-event dispatcher retries after process failure; duplicate
delivery is therefore expected and safe.

Clients persist one monotonic cursor per scope and cursor identifier. A sequence at or
below the cursor is ignored, the next sequence is applied, and a gap triggers
`GET /api/sync/:scopeKind/:scopeId/events?after=...`. A `410` means retained
history is insufficient and requires the bounded snapshot endpoint. Cursor
confirmation is advisory and never makes Redis authoritative.

Events are retained for 30 days. Compaction only removes published events.
Clients outside that window recover from a snapshot and existing paginated
entity endpoints.

## Event schema

Every event has an UUID, scope and monotonic sequence, type, entity type and
UUID, optional entity version, actor UUID, timestamp, schema version and a
small JSON payload. Payloads contain routing/reconciliation identifiers, not
tokens or message bodies.

Implemented durable event families:

- `message.created`, `message.updated`, `message.deleted`
- `thread.reply.created`
- `reaction.added`, `reaction.removed`
- `channel.created`, `channel.updated`, `channel.deleted`
- `member.added`, `member.roles.updated`, `member.removed`
- `role.created`, `role.updated`, `role.deleted`
- `read_marker.updated`
- `conversation.muted`, `conversation.unmuted`

## Conflict policies

- Message creation keeps the existing `(author, channel, clientMessageId)`
  idempotency constraint and Redis accelerator.
- Message edits require `expectedVersion`; a stale version returns
  `409/STALE_WRITE`. The update uses a compare-and-increment write.
- Message deletion is an authoritative `deletedAt` tombstone and produces a
  durable deletion event.
- Reactions accept a desired membership state (`active`) and use
  upsert/delete-many semantics. Legacy toggle commands remain compatible.
- Channel read markers never replace a newer marker with an older message.
- Membership, role and permission changes follow workspace event order.
- Deleted channels and removed memberships override stale client state.

## Permission precedence

The server is authoritative; UI checks only control presentation. Resolution
is deterministic:

1. Workspace owner (allowed, except protected ownership operations).
2. Member-specific channel override.
3. Custom-role channel override.
4. Member workspace override.
5. Custom-role permission.
6. Built-in workspace-role permission.
7. Deny.

At each override level, explicit `false` denies and explicit `true` allows.
Private-channel membership is checked before permission resolution. An
administrator cannot manage an equal or higher built-in role, assign owner,
remove the owner, or grant a permission they do not have. Permission changes
increment `Workspace.permissionVersion`, making old Redis cache keys
unusable. Cache errors fall back to PostgreSQL and never grant a right.

Search, message history and attachment download retain their repository-level
channel filters. Socket subscriptions run the same server access checks.
Removing a member also removes that user's live sockets from the workspace
room immediately.

## Client and product boundaries

The existing `ConnectionManager` owns reconnect and invokes catch-up; there is
no second connection loop. Existing offline storage, outgoing outbox and
`clientMessageId` reconciliation remain in place. Drafts can exist both in the
encrypted desktop offline file and, for current channels/DMs, as plaintext
server `ChannelDraft`/`DmDraft` rows. Window layout and other device settings
are not synchronized.

`SyncCursor.deviceId` is only a client cursor label. It is not a cryptographic
device identity and does not authorize future encryption. The separate
`CryptographicDevice` directory has its own authenticated monotonic account
version and append-only change events.
