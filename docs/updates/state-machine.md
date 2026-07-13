# Update state machine

The update worker implements a persisted state machine. Only one operation may run at a time (enforced by `update.lock`).

## States

| State | Description |
|-------|-------------|
| `idle` | No active operation |
| `checking` | Fetching and comparing manifest |
| `update_available` | Newer version found (awaiting install) |
| `no_update_available` | System is up to date |
| `preparing` | Install requested, pipeline starting |
| `creating_backup` | Pre-update backup in progress |
| `downloading` | Package download in progress |
| `verifying` | Checksum and signature verification |
| `installing` | Staged install applying allowlisted operations |
| `restarting` | Restart marker written, services restarting |
| `validating` | Post-update health checks |
| `completed` | Update succeeded |
| `rollback_started` | Automatic rollback in progress |
| `rollback_completed` | Previous version restored |
| `failed` | Operation failed (rollback may have failed too) |
| `cancelled` | Download cancelled before install |

## Transitions

```mermaid
stateDiagram-v2
  [*] --> idle
  idle --> checking: check
  checking --> update_available: newer version
  checking --> no_update_available: up to date
  checking --> failed: error
  update_available --> preparing: install
  preparing --> creating_backup
  creating_backup --> downloading
  downloading --> verifying
  verifying --> installing
  installing --> restarting
  restarting --> validating
  validating --> completed: health ok
  validating --> failed: health failed
  failed --> rollback_started: auto rollback
  rollback_started --> rollback_completed: success
  rollback_started --> failed: rollback failed
  downloading --> cancelled: cancel
  creating_backup --> cancelled: cancel
```

## Recovery after interruption

On worker startup, `recoverInterruptedOperation()` inspects persisted state:

- **`rollback_started`**: completes rollback
- **`restarting` / `validating`**: re-runs health checks; marks completed if healthy
- **Other in-progress states**: automatic rollback when enabled, otherwise `failed`

## Cancellation

Cancellation is allowed only before installation begins (`preparing`, `creating_backup`, `downloading`, `verifying`).
