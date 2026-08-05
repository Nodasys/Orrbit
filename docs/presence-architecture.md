# Presence architecture

Orrbit presence is a Discord-class system with one authoritative connectivity model.

## Concepts

| Concept | Storage | Scope |
|---|---|---|
| Manual preference (`online` / `away` / `do_not_disturb` / `invisible`) | PostgreSQL `User.presenceStatus` | Durable, per user |
| Session connectivity | Redis lease + in-memory API ownership | Ephemeral, per device/session |
| Session activity (`active` / `idle`) | Redis session JSON + aggregated user activity | Ephemeral, per session |
| Effective display status | Computed + Redis `presence:status` | What others see |
| Revision | Redis `presence:revision:{userId}` | Stale-response protection |

Invisible always renders as **offline** to other users. DND stays DND while connected (idle does not demote it to Away). Auto-away only applies when manual status is Online.

## Authoritative connectivity

The API process that owns a live Socket.IO socket renews that session's Redis lease on a server timer (`SERVER_LEASE_RENEW_INTERVAL_MS`, 10s).

Renderer `setInterval` heartbeats are **diagnostic / repair only**. Chromium may throttle them when Orrbit is minimized, occluded, locked, or backgrounded. That must never mark a healthy socket offline.

On Redis restart, `renewOwnedSessions()` recreates leases for every still-owned socket without requiring Ctrl+R.

## Redis keys (no KEYS scans)

- `presence:session:{sessionId}` — JSON lease with TTL (crash detection)
- `presence:user:{userId}:sessions` — SET index of session ids
- `presence:status` / `presence:activity` — hashes
- `presence:active_users` — SET of users believed online
- `presence:revision:{userId}` — monotonic integer

Batch display lookups use `SCARD` + `HMGET` pipelines.

## Client

`usePresenceStore` is the canonical live presence source. UI surfaces resolve status through `useDisplayPresence` / `useSelfPresence` / `PresenceBadge`. Chat and DM stores may mirror for legacy fields, but realtime events apply through the presence store with revision checks.

On focus / visibility / system-resume the client reasserts activity and reloads self presence — no renderer reload.
