# Global user discovery

## Scope

Orrbit user discovery is authenticated and instance-wide. Users no longer need
to share a workspace before they can find one another, inspect a safe profile,
send a contact request, or resolve a permitted direct conversation.

The feature extends the existing `ContactRelationship`, `UserBlock`,
`DmMessageRequest`, `DmConversation`, notification, profile, and Socket.IO
paths. It does not introduce a second relationship or messaging system.

## Search API

`GET /api/dm/users/search?q=<query>&limit=<1..20>&cursor=<user-id>` requires a
valid session. Queries must contain at least three characters. A query can expose
at most 100 ranked candidates and returns pages of at most 20 results.

Ranking is deterministic:

1. exact normalized username;
2. username prefix;
3. partial username;
4. display-name match;
5. mutual-workspace context;
6. existing or pending relationship.

The response is deliberately separate from the full `User` model:

```json
{
  "id": "existing-public-user-uuid",
  "username": "exampleuser",
  "displayName": "Example User",
  "avatarUrl": null,
  "presence": null,
  "customStatus": null,
  "mutualWorkspaceCount": 0,
  "relationship": "none",
  "canSendContactRequest": true,
  "canSendMessageRequest": false,
  "canOpenConversation": false
}
```

Email, phone, recovery data, sessions, workspace identities, private notes,
moderation data, IP addresses, and authentication fields are never selected or
serialized by global search. A stranger opening a discovered profile cannot
resolve an email address even when older email-visibility preferences are
permissive.

## Discoverability and privacy

Four audiences are supported for every discovery rule: `everyone`,
`shared_workspace`, `contacts`, and `nobody`.

- `whoCanFindByUsername` defaults to `everyone`.
- `whoCanFindByDisplayName` defaults to `shared_workspace`.
- `whoCanSendContactRequest` defaults to `everyone`.
- `whoCanMessageRequest` keeps its existing `shared_workspace` default.

Legacy `searchVisibility`, `allowContactRequests`, and `allowFriendRequests`
values remain honored. The API evaluates the subject's settings before adding a
result. Hidden accounts are absent rather than returned with a frontend-only
flag.

Only active, non-disabled, non-deleted accounts are eligible. The current user
is excluded. A subject who blocked the viewer is absent; a user blocked by the
viewer may be shown only as `blocked_by_me` so the viewer can unblock them.

## Relationship states

The canonical states are `self`, `none`, `outgoing_request`,
`incoming_request`, `contact`, `blocked_by_me`, `blocked_me`, and
`messaging_restricted`. Search never returns contradictory action flags.

`ContactRelationship.pairKey` is the sorted pair of user UUIDs. The unique
constraint permits one row per pair regardless of direction:

- send creates or reuses a single `pending` row;
- repeated sends return the existing row without another notification;
- reciprocal sends atomically accept the existing request;
- accept changes that row to `accepted`;
- decline retains it as `declined` for the 24-hour resend cooldown;
- cancel deletes a pending row;
- remove deletes the accepted row while preserving DM history.

The migration collapses legacy duplicate accepted rows before adding the unique
pair constraint.

## Direct messages and blocking

Direct conversations use the sorted `DmConversation.participantKey` together
with immutable `securityMode`. Search actions call the canonical
`resolveOrCreateDirect` service for `SERVER_ENCRYPTED`, so retries and
concurrent opens resolve to one current conversation. The composite uniqueness
allows a separate future E2EE successor without converting existing history.
Non-contacts create the existing controlled message request only when
`whoCanMessageRequest` permits it.

Every raw contact and direct-message operation derives the sender from the
authenticated session. Blocks are checked server-side. Blocking removes pending
or accepted contact state, blocks pending message requests, removes unread
interaction notifications, and prevents direct conversation resolution.

## Abuse prevention

- Search is authenticated and limited to 60 requests per user per minute.
- Contact requests are limited to 20 per user per hour.
- Search input, page size, and total candidate count are hard-bounded.
- Declined requests have a 24-hour resend cooldown.
- Pair uniqueness suppresses repeated clicks, retries, and races.
- Rate-limit and block/unblock events are written to the security audit log
  without search contents, email addresses, tokens, or hidden account data.
- PostgreSQL trigram indexes cover normalized username and case-insensitive
  display-name matching. Relationship, block, and direct-pair lookups retain
  their unique/indexed paths. Per-result workspace or relationship queries are
  avoided by batched lookups.

## Notifications and real-time behavior

Contact sends create one deduplicated `DM_CONTACT_REQUEST` notification.
Acceptance creates one deduplicated `DM_CONTACT_ACCEPTED` notification. Clicking
either opens the actor's privacy-filtered profile.

`dm.relationship.updated` is emitted to both users for send, accept, decline,
cancel, remove, block, and unblock. Existing contact and block events remain
available. Open searches, profiles, DM lists, and notification state reconcile
from authoritative API data after events and reconnects; the UI does not claim
success until the API acknowledges an action.

## UI behavior

Direct Messages has one **Add contact** entry point. Its modal supports
debouncing, request cancellation, stale-response suppression, loading and empty
states, pagination, relationship-aware actions, keyboard submission, Escape,
focus return, screen-reader status announcements, and narrow-window wrapping.
All labels are available in English and French.

## Migration and verification

Migration: `20260723120000_global_user_discovery`

- enables `pg_trgm`;
- backfills and uniquely indexes `ContactRelationship.pairKey`;
- removes legacy duplicate pair rows while preferring accepted state;
- adds trigram indexes for normalized username and display name.

Run:

```bash
npm run build:shared
npm run prisma:generate --workspace @orrbit/api
npm run test:dm
npm run typecheck --workspace @orrbit/desktop
npm run build --workspace @orrbit/api
```

Database-backed end-to-end verification requires PostgreSQL and Redis with the
new migration deployed. The key scenarios are: no shared workspace, hidden
subject, contact requests disabled, repeated send, reciprocal send, block,
existing contact, pending incoming request, and canonical DM reuse.
