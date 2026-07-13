#!/usr/bin/env bash
# Bootstrap or redeploy Orrbit on a Raspberry Pi host.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib/common.sh
source "${SCRIPT_DIR}/lib/common.sh"

require_orrbit_user
ensure_directories

cd "${ORRBIT_ROOT}"

if [[ ! -f ".env" ]]; then
  cp ".env.example" ".env"
  log "Created .env from .env.example — review secrets before production use"
fi

log "Building and starting Orrbit"
docker compose up -d --build

if command -v systemctl >/dev/null 2>&1; then
  sudo cp "${SCRIPT_DIR}/systemd/orrbit-updater.service" /etc/systemd/system/orrbit-updater.service
  sudo cp "${SCRIPT_DIR}/systemd/orrbit-update-restart.path" /etc/systemd/system/orrbit-update-restart.path
  sudo cp "${SCRIPT_DIR}/systemd/orrbit-update-restart.service" /etc/systemd/system/orrbit-update-restart.service
  sudo systemctl daemon-reload
  sudo systemctl enable --now orrbit-updater.service
  sudo systemctl enable --now orrbit-update-restart.path
fi

"${SCRIPT_DIR}/health-check.sh"
log "Deploy complete"
