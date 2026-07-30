#!/usr/bin/env bash
set -euo pipefail

ORRBIT_ROOT="${ORRBIT_ROOT:-/opt/orrbit}"
ENV_FILE="$ORRBIT_ROOT/config/.env"
CURRENT="$(readlink -f "$ORRBIT_ROOT/current")"
export ORRBIT_RELEASE="${CURRENT##*/}"
cd "$CURRENT"
compose=(docker compose --env-file "$ENV_FILE" -f "$CURRENT/deploy/vps/docker-compose.yml")

backup_id="$("${compose[@]}" exec -T api npx tsx src/modules/operations/backup.cli.ts create "${1:-manual}" --protected)"
echo "$backup_id"
if [[ "${2:-}" == "--restore-test" ]]; then
  "${compose[@]}" exec -T api npx tsx src/modules/operations/backup.cli.ts restore-test "$backup_id"
fi
