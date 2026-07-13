#!/usr/bin/env bash
set -euo pipefail

BACKUP_PATH="${1:-}"
ORRBIT_HOME="${ORRBIT_HOME:-/home/laxyny/orrbit}"
ORRBIT_DATA_DIR="${ORRBIT_DATA_DIR:-$ORRBIT_HOME/data}"

if [[ -z "$BACKUP_PATH" ]]; then
  echo "Usage: restore-rpi.sh /home/laxyny/orrbit/data/backups/<timestamp>" >&2
  exit 1
fi

if [[ ! -d "$BACKUP_PATH" ]]; then
  echo "Backup directory not found: $BACKUP_PATH" >&2
  exit 1
fi

echo "WARNING: This will overwrite the current database and uploads." >&2
echo "Backup: $BACKUP_PATH" >&2
read -r -p "Type RESTORE to continue: " confirm
if [[ "$confirm" != "RESTORE" ]]; then
  echo "Aborted."
  exit 1
fi

if [[ -f "$BACKUP_PATH/postgres.sql.gz" ]]; then
  gunzip -c "$BACKUP_PATH/postgres.sql.gz" | docker exec -i orrbit-rpi-postgres psql -U orrbit orrbit
fi

if [[ -f "$BACKUP_PATH/uploads.tar.gz" ]]; then
  tar -xzf "$BACKUP_PATH/uploads.tar.gz" -C "$ORRBIT_DATA_DIR"
fi

echo "Restore complete."
