#!/usr/bin/env bash
set -euo pipefail

RPI_HOST="${RPI_HOST:-192.168.1.21}"
RPI_USER="${RPI_USER:-laxyny}"
RPI_SSH_KEY="${RPI_SSH_KEY:-$HOME/.ssh/id_ed25519_orrbit}"
ORRBIT_HOME="${ORRBIT_HOME:-/home/$RPI_USER/orrbit}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../../.." && pwd)"
REMOTE_SCRIPT_DIR="$ORRBIT_HOME/.deploy-scripts"

SSH_OPTS=(-o StrictHostKeyChecking=accept-new -o IdentitiesOnly=yes -i "$RPI_SSH_KEY")

if [[ ! -f "$RPI_SSH_KEY" ]]; then
  echo "SSH key not found: $RPI_SSH_KEY" >&2
  echo "Generate with: ssh-keygen -t ed25519 -f ~/.ssh/id_ed25519_orrbit -C orrbit-rpi-deploy" >&2
  exit 1
fi

upload_deploy_scripts() {
  ssh "${SSH_OPTS[@]}" "$RPI_USER@$RPI_HOST" "mkdir -p '$REMOTE_SCRIPT_DIR'"
  tar -czf - -C "$SCRIPT_DIR" . | ssh "${SSH_OPTS[@]}" "$RPI_USER@$RPI_HOST" "tar -xzf - -C '$REMOTE_SCRIPT_DIR'"
}

sync_app_to_pi() {
  local dest="$RPI_USER@$RPI_HOST:$ORRBIT_HOME/app/"
  local -a excludes=(
    --exclude node_modules
    --exclude .git
    --exclude storage
    --exclude dist
    --exclude out
    --exclude .env
    --exclude '.env.*'
    --exclude deploy/raspberry/data
    --exclude '*.log'
  )
  if command -v rsync >/dev/null 2>&1; then
    rsync -az --delete "${excludes[@]}" \
      -e "ssh ${SSH_OPTS[*]}" \
      "$REPO_ROOT/" "$dest"
    return
  fi
  echo "rsync not found; using tar over SSH..."
  ssh "${SSH_OPTS[@]}" "$RPI_USER@$RPI_HOST" "mkdir -p '$ORRBIT_HOME/app'"
  tar -czf - -C "$REPO_ROOT" \
    --exclude=node_modules \
    --exclude=.git \
    --exclude=storage \
    --exclude=dist \
    --exclude=out \
    --exclude=.env \
    --exclude='.env.*' \
    --exclude=deploy/raspberry/data \
    --exclude='*.log' \
    . | ssh "${SSH_OPTS[@]}" "$RPI_USER@$RPI_HOST" "tar -xzf - -C '$ORRBIT_HOME/app'"
}

echo "=== Deploy Orrbit to $RPI_USER@$RPI_HOST ==="

upload_deploy_scripts
ssh "${SSH_OPTS[@]}" "$RPI_USER@$RPI_HOST" \
  "ORRBIT_HOME='$ORRBIT_HOME' ORRBIT_SCRIPT_DIR='$REMOTE_SCRIPT_DIR' bash -s" <"$SCRIPT_DIR/bootstrap-rpi.sh"

echo "Syncing application source..."
sync_app_to_pi

echo "Starting services..."
ssh "${SSH_OPTS[@]}" "$RPI_USER@$RPI_HOST" bash -s <<EOF
set -euo pipefail
export ORRBIT_HOME='$ORRBIT_HOME'
export ORRBIT_DATA_DIR='$ORRBIT_HOME/data'
export ORRBIT_CONFIG_DIR='$ORRBIT_HOME/config'
set -a
source '$ORRBIT_HOME/config/.env'
set +a
cd '$ORRBIT_HOME/app/deploy/raspberry'
docker compose --env-file '$ORRBIT_HOME/config/.env' -f docker-compose.raspberry.yml down 2>/dev/null || true
docker compose --env-file '$ORRBIT_HOME/config/.env' -f docker-compose.raspberry.yml build api
docker compose --env-file '$ORRBIT_HOME/config/.env' -f docker-compose.raspberry.yml up -d
ORRBIT_HOME='$ORRBIT_HOME' ORRBIT_USER='$RPI_USER' bash '$ORRBIT_HOME/app/deploy/raspberry/scripts/setup-rpi-host.sh'
EOF

echo "Waiting for API health..."
for i in $(seq 1 30); do
  if curl -fsS "http://$RPI_HOST:4000/health" >/dev/null 2>&1; then
    curl -fsS "http://$RPI_HOST:4000/health"
    echo
    echo "Deployment successful: http://$RPI_HOST:4000"
    exit 0
  fi
  sleep 3
done

echo "API health check timed out. Run: npm run rpi:logs" >&2
exit 1