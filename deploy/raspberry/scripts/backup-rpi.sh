#!/usr/bin/env bash
set -euo pipefail

ORRBIT_HOME="${ORRBIT_HOME:-/home/laxyny/orrbit}"
ORRBIT_DATA_DIR="${ORRBIT_DATA_DIR:-$ORRBIT_HOME/data}"
STAMP="$(date +%Y%m%d-%H%M%S)"
BACKUP_DIR="$ORRBIT_DATA_DIR/backups/$STAMP"

mkdir -p "$BACKUP_DIR"

echo "Creating PostgreSQL backup..."
docker exec orrbit-rpi-postgres pg_dump -U orrbit orrbit | gzip >"$BACKUP_DIR/postgres.sql.gz"

echo "Archiving uploads..."
tar -czf "$BACKUP_DIR/uploads.tar.gz" -C "$ORRBIT_DATA_DIR" uploads

echo "Backup written to $BACKUP_DIR"
echo "(.env is not included by default)"
