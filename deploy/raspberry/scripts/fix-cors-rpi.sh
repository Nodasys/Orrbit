#!/usr/bin/env bash
set -euo pipefail

RPI_HOST="${RPI_HOST:-192.168.1.21}"
RPI_USER="${RPI_USER:-laxyny}"
RPI_SSH_KEY="${RPI_SSH_KEY:-$HOME/.ssh/id_ed25519_orrbit}"
ORRBIT_HOME="${ORRBIT_HOME:-/home/$RPI_USER/orrbit}"
SSH_OPTS=(-o StrictHostKeyChecking=accept-new -o IdentitiesOnly=yes -i "$RPI_SSH_KEY")

CORS_ORIGIN="${CORS_ORIGIN:-http://localhost:5173,http://localhost:5174,http://localhost:5175}"

ssh "${SSH_OPTS[@]}" "$RPI_USER@$RPI_HOST" bash -s <<EOF
set -euo pipefail
ENV_FILE="$ORRBIT_HOME/config/.env"
if grep -q '^CORS_ORIGIN=' "\$ENV_FILE"; then
  sed -i 's|^CORS_ORIGIN=.*|CORS_ORIGIN=$CORS_ORIGIN|' "\$ENV_FILE"
else
  echo "CORS_ORIGIN=$CORS_ORIGIN" >> "\$ENV_FILE"
fi
grep '^CORS_ORIGIN=' "\$ENV_FILE"
cd "$ORRBIT_HOME/app/deploy/raspberry"
export ORRBIT_HOME="$ORRBIT_HOME"
export ORRBIT_DATA_DIR="$ORRBIT_HOME/data"
export ORRBIT_CONFIG_DIR="$ORRBIT_HOME/config"
set -a
source "$ORRBIT_HOME/config/.env"
set +a
docker compose -f docker-compose.raspberry.yml up -d --force-recreate api
sleep 5
curl -fsS http://127.0.0.1:4000/health
docker exec orrbit-rpi-api printenv CORS_ORIGIN
EOF

echo "Pi CORS updated and API restarted."
