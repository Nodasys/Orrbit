#!/usr/bin/env bash
set -euo pipefail

RPI_HOST="${RPI_HOST:-192.168.1.21}"
RPI_USER="${RPI_USER:-laxyny}"
RPI_SSH_KEY="${RPI_SSH_KEY:-$HOME/.ssh/id_ed25519_orrbit}"
ORRBIT_HOME="${ORRBIT_HOME:-/home/$RPI_USER/orrbit}"
SSH_OPTS=(-o StrictHostKeyChecking=accept-new -i "$RPI_SSH_KEY")

ssh "${SSH_OPTS[@]}" "$RPI_USER@$RPI_HOST" bash -s <<EOF
set -euo pipefail
export ORRBIT_HOME='$ORRBIT_HOME'
export ORRBIT_DATA_DIR='$ORRBIT_HOME/data'
export ORRBIT_CONFIG_DIR='$ORRBIT_HOME/config'
set -a
source '$ORRBIT_HOME/config/.env'
set +a
cd '$ORRBIT_HOME/app/deploy/raspberry'
docker compose -f docker-compose.raspberry.yml stop
EOF

echo "Containers stopped. Volumes and data were preserved."
