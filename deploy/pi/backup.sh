#!/usr/bin/env bash
# Create a pre-update backup archive for Orrbit on Raspberry Pi.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib/common.sh
source "${SCRIPT_DIR}/lib/common.sh"

require_orrbit_user
ensure_directories

BACKUP_ID="${1:-$(date +%Y%m%d-%H%M%S)}"
BACKUP_DIR="${ORRBIT_DATA_DIR}/backups"
ARCHIVE="${BACKUP_DIR}/${BACKUP_ID}.tar.gz"
STAGING="${BACKUP_DIR}/${BACKUP_ID}-staging"

mkdir -p "${STAGING}" "${BACKUP_DIR}"

log "Creating backup ${BACKUP_ID}"

cp "${ORRBIT_ROOT}/VERSION" "${STAGING}/version.txt"
[[ -f "${ORRBIT_ROOT}/.env" ]] && cp "${ORRBIT_ROOT}/.env" "${STAGING}/env.txt"
[[ -f "${ORRBIT_ROOT}/docker-compose.yml" ]] && cp "${ORRBIT_ROOT}/docker-compose.yml" "${STAGING}/deploy.yml"
[[ -f "${ORRBIT_DATA_DIR}/state/installed.json" ]] && cp "${ORRBIT_DATA_DIR}/state/installed.json" "${STAGING}/installed.txt"

cat > "${STAGING}/backup-manifest.json" <<EOF
{"backupId":"${BACKUP_ID}","createdAt":"$(date -Iseconds)"}
EOF

tar -czf "${ARCHIVE}" -C "${STAGING}" .
rm -rf "${STAGING}"

if ! tar -tzf "${ARCHIVE}" >/dev/null 2>&1; then
  echo "Backup archive is not readable: ${ARCHIVE}" >&2
  exit 1
fi

log "Backup created at ${ARCHIVE}"
echo "${BACKUP_ID}"
