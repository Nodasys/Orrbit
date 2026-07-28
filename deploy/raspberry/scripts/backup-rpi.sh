#!/usr/bin/env bash
set -euo pipefail

ORRBIT_HOME="${ORRBIT_HOME:-/home/laxyny/orrbit}"
ORRBIT_CONFIG_DIR="${ORRBIT_CONFIG_DIR:-$ORRBIT_HOME/config}"
COMPOSE_DIR="$ORRBIT_HOME/app/deploy/raspberry"

set -a
# shellcheck disable=SC1090
source "$ORRBIT_CONFIG_DIR/.env"
set +a

cd "$COMPOSE_DIR"
docker compose --env-file "$ORRBIT_CONFIG_DIR/.env" -f docker-compose.raspberry.yml \
  exec -T api npx tsx src/modules/operations/backup.cli.ts create "${1:-manual}" --protected
