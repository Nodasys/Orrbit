# Orrbit instance update system architecture

This document covers self-hosted instance packages, primarily Raspberry Pi.
Windows application releases use a separate feed and are documented in
[desktop-releases.md](./desktop-releases.md).

Orrbit updates are managed by a dedicated **update worker** service that runs alongside the API. The desktop settings UI talks only to the API; the API proxies narrowly scoped operations to the worker using a shared internal token.

## Components

| Component | Role |
|-----------|------|
| `apps/update-worker` | State machine, manifest retrieval, download, verification, backup, staged install, health validation, rollback |
| `apps/api/src/modules/updates` | Authenticated admin API, WebSocket progress relay, database history sync |
| `packages/shared` | Manifest schema, semver utilities, DTOs, socket event names |
| `VERSION` (repo root) | Installed version source of truth |
| `deploy/pi/` | Raspberry Pi backup, restore, restart, health-check, systemd units |
| `updates/` | Sample manifest, dev packages, public signing key |

## Data flow

```mermaid
sequenceDiagram
  participant UI as Settings UI
  participant API as Orrbit API
  participant Worker as Update Worker
  participant Source as Manifest Source

  UI->>API: POST /updates/check
  API->>Worker: POST /internal/check
  Worker->>Source: Fetch manifest
  Worker-->>API: Availability
  API-->>UI: Latest version + release notes

  UI->>API: POST /updates/install
  API->>Worker: POST /internal/install
  Worker->>Worker: Backup → Download → Verify → Stage → Install
  Worker->>Worker: Restart marker + health checks
  Worker-->>API: Progress (polled + WebSocket)
  API-->>UI: Real-time progress
```

## Security boundaries

- The worker listens on **127.0.0.1 only**.
- All worker routes require `x-updater-internal-token`.
- Update packages cannot execute arbitrary shell commands; only allowlisted install operations from `install-plan.json`.
- Archives are extracted into isolated staging directories with path traversal protection.
- SHA-256 verification is mandatory; Ed25519 signature verification is supported when manifest includes a signature.

## State persistence

Update state is stored under `UPDATE_DATA_DIR` (default `./data/update`):

- `state/operation.json` — current operation and last availability
- `state/config.json` — worker configuration
- `state/history.jsonl` — append-only update history
- `state/installed.json` — installed version metadata
- `lock/update.lock` — prevents concurrent updates

On startup the worker runs **interruption recovery** for incomplete operations.

## Versioning

Semantic versioning (`MAJOR.MINOR.PATCH`) is enforced by `@orrbit/shared` semver utilities. Updates are offered only when the manifest version is strictly newer than the installed version and satisfies `minimumSupportedVersion`.

## Raspberry Pi integration

On a Pi host:

1. `deploy/pi/deploy.sh` starts Docker Compose and optional systemd units.
2. The update worker runs as `orrbit-updater.service` (host) or as the `update-worker` Compose service.
3. When an update requires restart, the worker writes `state/restart-requested.json`.
4. `orrbit-update-restart.path` triggers `deploy/pi/restart.sh`.

See [development.md](./development.md) for local testing and [release-checklist.md](./release-checklist.md) for publishing.
