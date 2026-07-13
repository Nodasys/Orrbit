#!/usr/bin/env bash
set -euo pipefail
RPI_HOST="${RPI_HOST:-192.168.1.21}"
RPI_USER="${RPI_USER:-laxyny}"
RPI_SSH_KEY="${RPI_SSH_KEY:-$HOME/.ssh/id_ed25519_orrbit}"
ORRBIT_HOME="${ORRBIT_HOME:-/home/$RPI_USER/orrbit}"
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
SSH_OPTS=(-o StrictHostKeyChecking=accept-new -o IdentitiesOnly=yes -i "$RPI_SSH_KEY")

echo "Syncing API health fix to Pi..."
ssh "${SSH_OPTS[@]}" "$RPI_USER@$RPI_HOST" "mkdir -p '$ORRBIT_HOME/app'"
tar -czf - -C "$REPO_ROOT" apps/api/src/routes/health.routes.ts | \
  ssh "${SSH_OPTS[@]}" "$RPI_USER@$RPI_HOST" "tar -xzf - -C '$ORRBIT_HOME/app'"

ssh "${SSH_OPTS[@]}" "$RPI_USER@$RPI_HOST" bash -s <<REMOTE
set -euo pipefail
export ORRBIT_HOME='$ORRBIT_HOME'
export ORRBIT_DATA_DIR='$ORRBIT_HOME/data'
export ORRBIT_CONFIG_DIR='$ORRBIT_HOME/config'
set -a
source '$ORRBIT_HOME/config/.env'
set +a
cd '$ORRBIT_HOME/app/deploy/raspberry'
docker compose -f docker-compose.raspberry.yml build api
docker compose -f docker-compose.raspberry.yml up -d --force-recreate api
sleep 15
curl -fsS http://127.0.0.1:4000/health
echo
REMOTE
