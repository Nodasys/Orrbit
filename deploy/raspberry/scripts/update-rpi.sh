#!/usr/bin/env bash
set -euo pipefail

RPI_HOST="${RPI_HOST:-192.168.1.21}"
RPI_USER="${RPI_USER:-laxyny}"
RPI_SSH_KEY="${RPI_SSH_KEY:-$HOME/.ssh/id_ed25519_orrbit}"
ORRBIT_HOME="${ORRBIT_HOME:-/home/$RPI_USER/orrbit}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../../.." && pwd)"

SSH_OPTS=(-o StrictHostKeyChecking=accept-new -i "$RPI_SSH_KEY")

echo "=== Update Orrbit on $RPI_HOST ==="

rsync -az --delete \
  --exclude node_modules \
  --exclude .git \
  --exclude storage \
  --exclude dist \
  --exclude out \
  --exclude .env \
  --exclude '.env.*' \
  --exclude deploy/raspberry/data \
  --exclude '*.log' \
  -e "ssh ${SSH_OPTS[*]}" \
  "$REPO_ROOT/" "$RPI_USER@$RPI_HOST:$ORRBIT_HOME/app/"

ssh "${SSH_OPTS[@]}" "$RPI_USER@$RPI_HOST" bash -s <<EOF
set -euo pipefail
export ORRBIT_HOME='$ORRBIT_HOME'
export ORRBIT_DATA_DIR='$ORRBIT_HOME/data'
export ORRBIT_CONFIG_DIR='$ORRBIT_HOME/config'
set -a
source '$ORRBIT_HOME/config/.env'
set +a
cd '$ORRBIT_HOME/app/deploy/raspberry'
if [[ ! -f '$ORRBIT_HOME/config/backup-passphrase' ]]; then
  openssl rand -base64 48 >'$ORRBIT_HOME/config/backup-passphrase'
  chmod 600 '$ORRBIT_HOME/config/backup-passphrase'
fi
docker compose -f docker-compose.raspberry.yml build api
docker compose -f docker-compose.raspberry.yml run --rm --no-deps api \
  npx tsx src/modules/operations/backup.cli.ts create pre_update --protected
docker compose -f docker-compose.raspberry.yml up -d
EOF

curl -fsS "http://$RPI_HOST:4000/health" || { echo "Health check failed" >&2; exit 1; }
echo
echo "Update complete."
