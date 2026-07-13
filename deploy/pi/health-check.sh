#!/usr/bin/env bash
# Verify that Orrbit core services respond after deploy or update.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib/common.sh
source "${SCRIPT_DIR}/lib/common.sh"

API_URL="${ORRBIT_API_HEALTH_URL:-http://127.0.0.1:4000}"
TIMEOUT="${ORRBIT_HEALTH_TIMEOUT:-10}"
RETRIES="${ORRBIT_HEALTH_RETRIES:-5}"
DELAY="${ORRBIT_HEALTH_DELAY:-3}"

check_endpoint() {
  local path="$1"
  curl --silent --show-error --fail --max-time "${TIMEOUT}" \
    -H "Accept: application/json" \
    "${API_URL}${path}" >/dev/null
}

for attempt in $(seq 1 "${RETRIES}"); do
  if check_endpoint "/health" && check_endpoint "/api/system/health"; then
    log "Health checks passed (attempt ${attempt})"
    exit 0
  fi
  log "Health check attempt ${attempt}/${RETRIES} failed; retrying in ${DELAY}s"
  sleep "${DELAY}"
done

echo "Health checks failed after ${RETRIES} attempts" >&2
exit 1
