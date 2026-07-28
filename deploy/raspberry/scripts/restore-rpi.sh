#!/usr/bin/env bash
set -euo pipefail

BACKUP_ID="${1:-}"
ORRBIT_HOME="${ORRBIT_HOME:-/home/laxyny/orrbit}"
ORRBIT_CONFIG_DIR="${ORRBIT_CONFIG_DIR:-$ORRBIT_HOME/config}"
COMPOSE_DIR="$ORRBIT_HOME/app/deploy/raspberry"

if [[ ! "$BACKUP_ID" =~ ^[a-zA-Z0-9_-]{8,80}$ ]]; then
  echo "Usage: restore-rpi.sh <backup-id> [--database-only] [--with-config]" >&2
  exit 1
fi

echo "This keeps the current database/storage as recovery copies, but stops Orrbit writes." >&2
read -r -p "Type RESTORE $BACKUP_ID to continue: " confirmation
[[ "$confirmation" == "RESTORE $BACKUP_ID" ]] || { echo "Aborted."; exit 1; }

set -a
# shellcheck disable=SC1090
source "$ORRBIT_CONFIG_DIR/.env"
set +a
cd "$COMPOSE_DIR"
compose=(docker compose --env-file "$ORRBIT_CONFIG_DIR/.env" -f docker-compose.raspberry.yml)

echo "Creating protected safety backup..."
"${compose[@]}" exec -T api npx tsx src/modules/operations/backup.cli.ts create safety --protected

echo "Stopping application writers..."
"${compose[@]}" stop api
trap '"${compose[@]}" up -d api >/dev/null 2>&1 || true' EXIT

"${compose[@]}" run --rm --no-deps api \
  npx tsx src/modules/operations/backup.cli.ts restore "$BACKUP_ID" --writes-stopped "${@:2}"

"${compose[@]}" up -d api
for _ in $(seq 1 30); do
  if curl -fsS http://127.0.0.1:4000/health >/dev/null; then
    trap - EXIT
    echo "Restore completed and Orrbit health validation passed."
    exit 0
  fi
  sleep 2
done
echo "Restore completed but health validation failed; recovery copies were retained." >&2
exit 1
