#!/usr/bin/env bash
# Restore Orrbit from a backup archive created by backup.sh or the update worker.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib/common.sh
source "${SCRIPT_DIR}/lib/common.sh"

require_orrbit_user
ensure_directories

BACKUP_ID="${1:-}"
if [[ -z "${BACKUP_ID}" ]]; then
  echo "Usage: $0 <backup-id>" >&2
  exit 1
fi

ARCHIVE="${ORRBIT_DATA_DIR}/backups/${BACKUP_ID}.tar.gz"
if [[ ! -f "${ARCHIVE}" ]]; then
  echo "Backup not found: ${ARCHIVE}" >&2
  exit 1
fi

STAGING="${ORRBIT_DATA_DIR}/backups/${BACKUP_ID}-restore"
rm -rf "${STAGING}"
mkdir -p "${STAGING}"
tar -xzf "${ARCHIVE}" -C "${STAGING}"

[[ -f "${STAGING}/version.txt" ]] && cp "${STAGING}/version.txt" "${ORRBIT_ROOT}/VERSION"
[[ -f "${STAGING}/env.txt" ]] && cp "${STAGING}/env.txt" "${ORRBIT_ROOT}/.env"
[[ -f "${STAGING}/deploy.yml" ]] && cp "${STAGING}/deploy.yml" "${ORRBIT_ROOT}/docker-compose.yml"
[[ -f "${STAGING}/installed.txt" ]] && cp "${STAGING}/installed.txt" "${ORRBIT_DATA_DIR}/state/installed.json"

rm -rf "${STAGING}"
log "Restored backup ${BACKUP_ID}"
"${SCRIPT_DIR}/restart.sh"
