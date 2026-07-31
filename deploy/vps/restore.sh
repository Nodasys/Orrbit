#!/usr/bin/env bash
set -euo pipefail

BACKUP_ID="${1:-}"
ORRBIT_ROOT="${ORRBIT_ROOT:-/opt/orrbit}"
ENV_FILE="$ORRBIT_ROOT/config/.env"
source "$(dirname "$0")/wait-until.sh"
CURRENT="$(readlink -f "$ORRBIT_ROOT/current")"
export ORRBIT_RELEASE="${CURRENT##*/}"
cd "$CURRENT"
compose=(docker compose --env-file "$ENV_FILE" -f "$CURRENT/deploy/vps/docker-compose.yml")

if [[ ! "$BACKUP_ID" =~ ^[A-Za-z0-9_-]{8,80}$ ]]; then
  echo "Usage: restore.sh <backup-id> [--database-only] [--with-config]" >&2
  exit 1
fi

read -r -p "Type RESTORE $BACKUP_ID to stop writes and restore: " confirmation
[[ "$confirmation" == "RESTORE $BACKUP_ID" ]] || { echo "Aborted."; exit 1; }

"${compose[@]}" exec -T api npx tsx src/modules/operations/backup.cli.ts create safety --protected
"${compose[@]}" stop api media-worker
trap '"${compose[@]}" up -d api media-worker >/dev/null 2>&1 || true' EXIT
"${compose[@]}" run --rm --no-deps api \
  npx tsx src/modules/operations/backup.cli.ts restore "$BACKUP_ID" --writes-stopped "${@:2}"
"${compose[@]}" up -d api media-worker

restored_api_healthy() {
  local state
  state="$(docker inspect -f '{{.State.Health.Status}}' orrbit-api 2>/dev/null || echo missing)"
  echo "container health=$state"
  [[ "$state" == healthy ]]
}
if wait_until 90 "restored Orrbit API health" restored_api_healthy; then
  trap - EXIT
  echo "Restore completed; recovery copies were retained."
  exit 0
fi
echo "Restore completed but API health validation failed; recovery copies were retained." >&2
exit 1
