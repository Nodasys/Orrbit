# Orrbit operations and disaster recovery

## Authoritative data and recovery priority

Minimum service recovery order is PostgreSQL, encryption/config metadata, uploaded storage, API, then background workers. PostgreSQL is authoritative for accounts, messages, sync events, migrations, and job state. Uploaded storage is authoritative for media bytes. Redis contains presence, rate limits, caches, idempotency acceleration, and rebuildable queue hints; it is not backed up.

Configured `BACKUP_RPO_HOURS` and `BACKUP_RTO_MINUTES` are objectives, not guarantees. The operator dashboard separately shows the latest backup and measured isolated-restore duration.

## Backup format

Each `<id>.orrbit` is an OpenSSL AES-256-CBC archive using PBKDF2 (200,000 iterations). Its sibling `<id>.manifest.json` contains timestamps, backend/schema/storage versions, component sizes and SHA-256 checksums, restore compatibility, validation state, encryption metadata without the key, remote-copy state, and restore-test results. The passphrase file must be mode `0600`, outside the backup directory, and must be escrowed separately.

The components are:

- PostgreSQL custom-format `pg_dump`;
- all local uploaded storage, including media, avatars, and workspace assets;
- `VERSION`, Prisma schema, deployment configuration, and encrypted server configuration.

Only an archive that passes backup encryption and verification receives a
complete manifest. Failed or partial work remains hidden as
`.incomplete`/`.failed` state.

The archive can contain the database, server-readable media, configuration, and
the server encryption material needed for restoration. An operator with the
backup passphrase and restored server secrets can read current content. Backup
encryption protects the archive at rest; it is not end-to-end encryption.

Scheduled full backups run after `BACKUP_SCHEDULE_UTC`. Retention keeps the newest valid backup, all protected manual/pre-update/safety backups, and configurable daily/weekly/monthly buckets. Pruning runs only after a new backup verifies and is audit logged.

`BACKUP_STORAGE_SOURCE` is required when durable media uses S3 or another object store; it is an rclone source copied into the encrypted archive. `BACKUP_REMOTE_DEST` is an optional rclone destination for the finished encrypted archive. Production readiness requires a successful copy to storage outside the server's physical failure domain; another directory on the same disk does not qualify. Transport security is supplied by the selected rclone backend (SSH/TLS/object storage).

PostgreSQL point-in-time recovery is intentionally not claimed: WAL archiving and a tested WAL restore procedure are not configured.

## Commands

On Raspberry Pi:

```sh
orrbit-backup
docker compose --env-file /home/laxyny/orrbit/config/.env \
  -f /home/laxyny/orrbit/app/deploy/raspberry/docker-compose.raspberry.yml \
  exec -T api npx tsx src/modules/operations/backup.cli.ts verify BACKUP_ID
docker compose --env-file /home/laxyny/orrbit/config/.env \
  -f /home/laxyny/orrbit/app/deploy/raspberry/docker-compose.raspberry.yml \
  exec -T api npx tsx src/modules/operations/backup.cli.ts restore-test BACKUP_ID
/home/laxyny/orrbit/app/deploy/raspberry/scripts/restore-rpi.sh BACKUP_ID
```

Production restore requires typed confirmation, creates a protected safety backup, stops API writers, restores into a separate database, validates it, swaps databases, retains the previous database/storage as recovery copies, restarts Orrbit, and checks `/health`. Use `--database-only` or `--with-config` only when the recovery plan calls for it.

## Operator security and observability

Operator endpoints use instance permissions, never workspace roles. Bearer sessions are short-lived and revocable. Actions require password reauthentication; production actions also require 2FA to be enabled and a valid 2FA code. Routes can be restricted with `OPERATOR_ALLOWED_IPS`; destructive production restore is not exposed over HTTP. There are no shell or SQL endpoints.

`/api/metrics` requires the separate `METRICS_TOKEN`. Metrics use bounded method/route/status/event/version labels and never include user, message, conversation, or content identifiers. The dashboard caches its aggregate health snapshot for ten seconds. Operator actions, retention, maintenance changes, backup/restore tests, and failures are recorded in the append-only application audit table.

Alerts are deduplicated by key, include warning/critical severity and remediation, transition to recovered state, and optionally send one generic webhook notification per transition/severity change subject to cooldown. TLS certificate expiry remains the reverse proxy's responsibility.
