#!/usr/bin/env bash
set -euo pipefail

RELEASE_DIR="${1:-}"
ORRBIT_ROOT="${ORRBIT_ROOT:-/opt/orrbit}"
ENV_FILE="$ORRBIT_ROOT/config/.env"
source "$(dirname "$0")/wait-until.sh"

if [[ ! "$RELEASE_DIR" =~ ^/opt/orrbit/releases/[0-9]{14}-[0-9a-f]{7,40}$ || ! -f "$ENV_FILE" ]]; then
  echo "Invalid release or missing $ENV_FILE" >&2
  exit 1
fi

ORRBIT_ROOT="$ORRBIT_ROOT" bash "$RELEASE_DIR/deploy/vps/prepare-livekit.sh"

RELEASE_ID="${RELEASE_DIR##*/}"
COMPOSE_FILE="$RELEASE_DIR/deploy/vps/docker-compose.yml"
cd "$RELEASE_DIR"
export ORRBIT_RELEASE="$RELEASE_ID"
set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a
compose=(docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE")

available_kb="$(df --output=avail -k "$ORRBIT_ROOT" | tail -1)"
if (( available_kb < 5 * 1024 * 1024 )); then
  echo "Deployment requires at least 5 GiB free on $ORRBIT_ROOT" >&2
  exit 1
fi

previous_dir=""
previous_id=""
if [[ -L "$ORRBIT_ROOT/current" ]]; then
  previous_dir="$(readlink -f "$ORRBIT_ROOT/current")"
  previous_id="${previous_dir##*/}"
fi

if docker inspect -f '{{.State.Health.Status}}' orrbit-api 2>/dev/null | grep -qx healthy; then
  "${compose[@]}" exec -T api npx tsx src/modules/operations/backup.cli.ts create pre_update --protected
fi

"${compose[@]}" up -d postgres redis media-redis
# Recreate only Caddy first so the old HTTP/3 mapping releases UDP 443 while
# the existing API remains available over TCP 443.
"${compose[@]}" up -d --no-deps caddy
"${compose[@]}" up -d --force-recreate livekit
livekit_healthy() {
  local state status
  state="$(docker inspect -f '{{.State.Status}}' orrbit-livekit 2>/dev/null || echo missing)"
  status="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 5 http://127.0.0.1:7880/ || true)"
  echo "container=$state, HTTP ${status:-unreachable}"
  [[ "$state" == running && "$status" == 200 ]]
}
if ! wait_until 120 "LiveKit health endpoint" livekit_healthy; then
  "${compose[@]}" logs --tail=100 livekit media-redis >&2 || true
  if [[ -n "$previous_dir" ]]; then
    export ORRBIT_RELEASE="$previous_id"
    docker compose --env-file "$ENV_FILE" -f "$previous_dir/deploy/vps/docker-compose.yml" up -d --remove-orphans
  fi
  exit 1
fi

"${compose[@]}" build api
"${compose[@]}" stop api media-worker 2>/dev/null || true

if ! "${compose[@]}" run --rm --no-deps api npx prisma migrate deploy; then
  if [[ -n "$previous_dir" ]]; then
    export ORRBIT_RELEASE="$previous_id"
    docker compose --env-file "$ENV_FILE" -f "$previous_dir/deploy/vps/docker-compose.yml" up -d --remove-orphans
  fi
  exit 1
fi

"${compose[@]}" run --rm --no-deps api npx prisma migrate status
"${compose[@]}" up -d api

api_healthy() {
  local state
  state="$(docker inspect -f '{{.State.Health.Status}}' orrbit-api 2>/dev/null || echo missing)"
  echo "container health=$state"
  [[ "$state" == healthy ]]
}

if ! wait_until 180 "Orrbit API container health" api_healthy; then
  echo "New release failed health validation; restoring the previous application image." >&2
  "${compose[@]}" logs --tail=100 api caddy >&2 || true
  if [[ -n "$previous_dir" ]]; then
    export ORRBIT_RELEASE="$previous_id"
    docker compose --env-file "$ENV_FILE" -f "$previous_dir/deploy/vps/docker-compose.yml" up -d --remove-orphans
  fi
  echo "Database migrations were preserved; review compatibility before retrying." >&2
  exit 1
fi

"${compose[@]}" up -d media-worker caddy --remove-orphans
external_healthy() {
  local status
  status="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 10 "https://$ORRBIT_DOMAIN/health" || true)"
  echo "HTTP ${status:-unreachable}"
  [[ "$status" == 200 ]]
}
if ! wait_until 180 "public Orrbit health endpoint" external_healthy; then
  "${compose[@]}" logs --tail=100 caddy >&2 || true
  if [[ -n "$previous_dir" ]]; then
    export ORRBIT_RELEASE="$previous_id"
    docker compose --env-file "$ENV_FILE" -f "$previous_dir/deploy/vps/docker-compose.yml" up -d --remove-orphans
  fi
  exit 1
fi

ln -sfn "$RELEASE_DIR" "$ORRBIT_ROOT/.current-new"
mv -Tf "$ORRBIT_ROOT/.current-new" "$ORRBIT_ROOT/current"

mapfile -t releases < <(find "$ORRBIT_ROOT/releases" -mindepth 1 -maxdepth 1 -type d -printf '%f\n' | sort -r)
for old_id in "${releases[@]:5}"; do
  [[ "$old_id" =~ ^[0-9]{14}-[0-9a-f]{7,40}$ ]] || continue
  old_path="$ORRBIT_ROOT/releases/$old_id"
  [[ "$old_path" == /opt/orrbit/releases/* && "$old_path" != "$RELEASE_DIR" ]] || continue
  rm -rf -- "$old_path"
done

"${compose[@]}" ps
echo "Activated $RELEASE_ID at https://$ORRBIT_DOMAIN"
