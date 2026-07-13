#!/usr/bin/env bash
set -euo pipefail

ORRBIT_HOME="${ORRBIT_HOME:-/home/laxyny/orrbit}"
ORRBIT_DATA_DIR="${ORRBIT_DATA_DIR:-$ORRBIT_HOME/data}"
ORRBIT_CONFIG_DIR="${ORRBIT_CONFIG_DIR:-$ORRBIT_HOME/config}"
SCRIPT_DIR="${ORRBIT_SCRIPT_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)}"

echo "=== Orrbit Raspberry Pi bootstrap ==="
echo "Home: $ORRBIT_HOME"

"$SCRIPT_DIR/audit-rpi.sh"

docker_ready() {
  command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1
}

docker_accessible() {
  if docker info >/dev/null 2>&1; then
    return 0
  fi
  if groups | grep -q docker; then
    return 1
  fi
  return 1
}

if ! docker_ready; then
  echo "Installing Docker..."
  if command -v apt-get >/dev/null 2>&1; then
    sudo apt-get update
    sudo apt-get install -y ca-certificates curl
    curl -fsSL https://get.docker.com | sudo sh
  else
    echo "Docker missing and automatic install unsupported on this OS." >&2
    exit 1
  fi
fi

if ! docker compose version >/dev/null 2>&1; then
  echo "Docker Compose v2 plugin is required." >&2
  exit 1
fi

if ! docker info >/dev/null 2>&1; then
  echo "Adding $USER to docker group..."
  sudo usermod -aG docker "$USER"
  if ! sg docker -c "docker info" >/dev/null 2>&1; then
    echo "Docker group added. Using sg docker for this session."
    export ORRBIT_USE_SG_DOCKER=1
  fi
fi

run_docker() {
  if [[ "${ORRBIT_USE_SG_DOCKER:-0}" == "1" ]]; then
    sg docker -c "$*"
  else
    eval "$@"
  fi
}

echo "Creating deployment directories..."
mkdir -p \
  "$ORRBIT_HOME/app" \
  "$ORRBIT_DATA_DIR/postgres" \
  "$ORRBIT_DATA_DIR/redis" \
  "$ORRBIT_DATA_DIR/uploads/avatars" \
  "$ORRBIT_DATA_DIR/uploads/gifs" \
  "$ORRBIT_DATA_DIR/uploads/attachments" \
  "$ORRBIT_DATA_DIR/uploads/workspace-icons" \
  "$ORRBIT_DATA_DIR/backups" \
  "$ORRBIT_CONFIG_DIR" \
  "$ORRBIT_HOME/logs"

chown -R "$USER:$USER" "$ORRBIT_HOME" 2>/dev/null || true

if [[ ! -f "$ORRBIT_CONFIG_DIR/.env" ]]; then
  echo "Generating deployment secrets..."
  ORRBIT_HOME="$ORRBIT_HOME" ORRBIT_CONFIG_DIR="$ORRBIT_CONFIG_DIR" "$SCRIPT_DIR/generate-secrets.sh"
else
  echo "Keeping existing $ORRBIT_CONFIG_DIR/.env"
fi

echo "Running safe Docker test..."
if run_docker "docker run --rm hello-world:latest >/dev/null"; then
  echo "Docker test container OK"
fi

echo "Bootstrap complete."
