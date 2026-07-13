#!/usr/bin/env bash
set -euo pipefail

REMOTE_SCRIPT="${1:?Usage: remote-rpi.sh <script-name>}"
RPI_HOST="${RPI_HOST:-192.168.1.21}"
RPI_USER="${RPI_USER:-laxyny}"
RPI_SSH_KEY="${RPI_SSH_KEY:-$HOME/.ssh/id_ed25519_orrbit}"
ORRBIT_HOME="${ORRBIT_HOME:-/home/$RPI_USER/orrbit}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REMOTE_SCRIPT_DIR="$ORRBIT_HOME/.deploy-scripts"
SSH_OPTS=(-o StrictHostKeyChecking=accept-new -o IdentitiesOnly=yes -i "$RPI_SSH_KEY")

ssh "${SSH_OPTS[@]}" "$RPI_USER@$RPI_HOST" "mkdir -p '$REMOTE_SCRIPT_DIR'"
tar -czf - -C "$SCRIPT_DIR" . | ssh "${SSH_OPTS[@]}" "$RPI_USER@$RPI_HOST" "tar -xzf - -C '$REMOTE_SCRIPT_DIR'"

ssh "${SSH_OPTS[@]}" "$RPI_USER@$RPI_HOST" \
  "ORRBIT_HOME='$ORRBIT_HOME' ORRBIT_SCRIPT_DIR='$REMOTE_SCRIPT_DIR' bash -s" <"$SCRIPT_DIR/$REMOTE_SCRIPT"