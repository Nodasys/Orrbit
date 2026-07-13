#!/usr/bin/env bash
# Restart Orrbit application services after an update.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib/common.sh
source "${SCRIPT_DIR}/lib/common.sh"

require_orrbit_user
cd "${ORRBIT_ROOT}"

log "Restarting Orrbit services"
docker compose up -d --remove-orphans
"${SCRIPT_DIR}/health-check.sh"
