#!/usr/bin/env bash
set -euo pipefail

TARGET_ID="${1:-}"
ORRBIT_ROOT="${ORRBIT_ROOT:-/opt/orrbit}"
ENV_FILE="$ORRBIT_ROOT/config/.env"
source "$(dirname "$0")/wait-until.sh"
TARGET="$ORRBIT_ROOT/releases/$TARGET_ID"
CURRENT="$(readlink -f "$ORRBIT_ROOT/current")"

if [[ ! "$TARGET_ID" =~ ^[0-9]{14}-[0-9a-f]{7,40}$ || ! -f "$TARGET/deploy/vps/docker-compose.yml" ]]; then
  echo "Usage: rollback.sh <release-id>; available releases:" >&2
  find "$ORRBIT_ROOT/releases" -mindepth 1 -maxdepth 1 -type d -printf '%f\n' | sort -r >&2
  exit 1
fi

set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a
export ORRBIT_RELEASE="${CURRENT##*/}"
cd "$CURRENT"
current_compose=(docker compose --env-file "$ENV_FILE" -f "$CURRENT/deploy/vps/docker-compose.yml")
"${current_compose[@]}" exec -T api npx tsx src/modules/operations/backup.cli.ts create safety --protected

export ORRBIT_RELEASE="$TARGET_ID"
target_compose=(docker compose --env-file "$ENV_FILE" -f "$TARGET/deploy/vps/docker-compose.yml")
"${target_compose[@]}" up -d --remove-orphans

rollback_healthy() {
  local container_state status
  container_state="$(docker inspect -f '{{.State.Health.Status}}' orrbit-api 2>/dev/null || echo missing)"
  status="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 10 "https://$ORRBIT_DOMAIN/health" || true)"
  echo "container health=$container_state, public HTTP=${status:-unreachable}"
  [[ "$container_state" == healthy && "$status" == 200 ]]
}
if wait_until 120 "rollback target health" rollback_healthy; then
  ln -sfn "$TARGET" "$ORRBIT_ROOT/.current-new"
  mv -Tf "$ORRBIT_ROOT/.current-new" "$ORRBIT_ROOT/current"
  echo "Application rolled back to $TARGET_ID; database migrations were not reverted."
  exit 0
fi

export ORRBIT_RELEASE="${CURRENT##*/}"
"${current_compose[@]}" up -d --remove-orphans
echo "Rollback target failed health validation; current release restored." >&2
exit 1
