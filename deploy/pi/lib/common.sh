#!/usr/bin/env bash
# Shared helpers for Raspberry Pi deployment scripts.
set -euo pipefail

ORRBIT_ROOT="${ORRBIT_ROOT:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)}"
ORRBIT_DATA_DIR="${ORRBIT_DATA_DIR:-${ORRBIT_ROOT}/data/update}"
ORRBIT_USER="${ORRBIT_USER:-$(whoami)}"

log() {
  printf '[orrbit] %s\n' "$*"
}

require_orrbit_user() {
  if [[ "${EUID}" -eq 0 ]]; then
    echo "Run Orrbit deployment scripts as the dedicated orrbit user, not root." >&2
    exit 1
  fi
}

ensure_directories() {
  mkdir -p \
    "${ORRBIT_DATA_DIR}/state" \
    "${ORRBIT_DATA_DIR}/backups" \
    "${ORRBIT_DATA_DIR}/downloads" \
    "${ORRBIT_DATA_DIR}/staging" \
    "${ORRBIT_DATA_DIR}/releases" \
    "${ORRBIT_DATA_DIR}/logs" \
    "${ORRBIT_DATA_DIR}/lock"
  chmod 700 "${ORRBIT_DATA_DIR}" "${ORRBIT_DATA_DIR}/lock" 2>/dev/null || true
}
